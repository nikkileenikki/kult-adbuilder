import { trackTranscodeJob } from '../store/transcodeJobStore.js'

// Shared by the two places that transcode a Flashtalking video — the header's Video
// Assets window (VideoAssetsModal.jsx) and a video layer's own library
// (VideoProperties.jsx) — so naming and encode settings can't drift between them.
// The server side (functions/api/flashtalking/video-encode.js) validates the same
// settings again before they reach Flashtalking.

// The preferred settings. "Unchanged" audio gain is 0 dB; "unchanged" frame rate is
// null, meaning the source video's own frame rate is kept.
export const TRANSCODE_DEFAULTS = Object.freeze({
  videoBitrate: 700,
  audioBitrate: 96,
  audioSampleRate: 32000,
  audioGain: 0,
  frameRate: null,
})

export const VIDEO_BITRATE_RANGE = { min: 100, max: 10000 }
export const AUDIO_BITRATES = [32, 48, 64, 96, 128, 160, 192, 256, 320]
export const AUDIO_SAMPLE_RATES = [22050, 32000, 44100, 48000]
export const AUDIO_GAINS = [-10, -6, -3, 0, 3, 6, 10]
export const FRAME_RATES = [15, 23.976, 24, 25, 29.97, 30, 50, 60]

// Coerces stored or typed settings into a valid set, falling back to the preferred
// value for anything missing or out of range.
export function cleanTranscodeSettings(s = {}) {
  const pick = (v, list, fallback) => (list.includes(Number(v)) ? Number(v) : fallback)
  const vb = Math.round(Number(s.videoBitrate))
  return {
    videoBitrate: vb >= VIDEO_BITRATE_RANGE.min && vb <= VIDEO_BITRATE_RANGE.max ? vb : TRANSCODE_DEFAULTS.videoBitrate,
    audioBitrate: pick(s.audioBitrate, AUDIO_BITRATES, TRANSCODE_DEFAULTS.audioBitrate),
    audioSampleRate: pick(s.audioSampleRate, AUDIO_SAMPLE_RATES, TRANSCODE_DEFAULTS.audioSampleRate),
    audioGain: pick(s.audioGain, AUDIO_GAINS, TRANSCODE_DEFAULTS.audioGain),
    frameRate: s.frameRate == null || s.frameRate === '' ? null : pick(s.frameRate, FRAME_RATES, null),
  }
}

export function isDefaultTranscodeSettings(s) {
  const c = cleanTranscodeSettings(s)
  return Object.keys(TRANSCODE_DEFAULTS).every((k) => c[k] === TRANSCODE_DEFAULTS[k])
}

export function describeTranscodeSettings(s) {
  const c = cleanTranscodeSettings(s)
  return [
    `Video ${c.videoBitrate} kbps`,
    `Audio ${c.audioBitrate} kbps`,
    `${c.audioSampleRate / 1000} kHz`,
    c.audioGain ? `Gain ${c.audioGain > 0 ? '+' : ''}${c.audioGain} dB` : 'Gain unchanged',
    c.frameRate ? `${c.frameRate} fps` : 'Frame rate unchanged',
  ].join(' · ')
}

// Output names never contain spaces: each one becomes "_" (one per space, so typing a
// name and pasting it give the same result). A "/" or "\" is dropped too, since the
// name is used as the path in "<library>/<name>".
export function sanitizeOutputName(name) {
  return String(name ?? '').replace(/\s/g, '_').replace(/[/\\]/g, '')
}

const stripExt = (n) => String(n ?? '').replace(/\.[^.]+$/, '')

// True when a transcoded video with this name already exists in the library.
export function outputNameTaken(name, transcoded = []) {
  const n = stripExt(sanitizeOutputName(name)).toLowerCase()
  return !!n && transcoded.some((t) => stripExt(t.name).toLowerCase() === n)
}

// The automatic name: "<source>-<quality>-N", N one past the highest already used,
// so an existing encode is never overwritten.
export function autoOutputName(video, qualityLabel, transcoded = []) {
  const base = sanitizeOutputName(stripExt(video.name))
  const prefix = qualityLabel ? `${base}-${qualityLabel}-` : `${base}-`
  let maxIndex = 0
  transcoded.forEach((t) => {
    if (t.name.startsWith(prefix)) {
      const n = parseInt(t.name.slice(prefix.length), 10)
      if (!isNaN(n) && n > maxIndex) maxIndex = n
    }
  })
  return `${prefix}${maxIndex + 1}`
}

// Output size: a custom W×H is used as-is, a preset height keeps the source's aspect
// ratio, and both are rounded to even numbers (H.264 needs even dimensions).
export function transcodeDimensions(video, targetHeight, targetWidth) {
  const even = (v) => Math.round(v / 2) * 2
  if (targetWidth && targetHeight) return { width: even(targetWidth), height: even(targetHeight) }
  if (targetHeight && video.width && video.height) {
    return { width: even((video.width / video.height) * targetHeight), height: even(targetHeight) }
  }
  return { width: video.width, height: video.height }
}

// The size a video is transcoded to unless its settings say otherwise: its own aspect
// ratio at 480 pixels high (never larger than the source), even numbers.
export const DEFAULT_TRANSCODE_HEIGHT = 480
export function defaultTranscodeSize(video) {
  if (!video?.width || !video?.height) return { width: '', height: '' }
  const height = Math.min(DEFAULT_TRANSCODE_HEIGHT, video.height)
  return transcodeDimensions(video, height)
}

// Largest output Flashtalking is asked for, per side.
export const MAX_TRANSCODE_SIDE = 7680
export function validTranscodeSize(width, height) {
  const ok = (v) => Number.isFinite(Number(v)) && Number(v) >= 2 && Number(v) <= MAX_TRANSCODE_SIDE
  return ok(width) && ok(height)
}

// Starts the encode on Flashtalking; resolves to the output name it was given.
export async function startTranscode({ token, libraryId, video, targetHeight, qualityLabel, targetWidth, transcoded, outputName, settings }) {
  // A name of nothing but spaces (now underscores) counts as no name.
  const typed = /[^_]/.test(sanitizeOutputName(outputName)) ? sanitizeOutputName(outputName) : ''
  const name = typed || autoOutputName(video, qualityLabel, transcoded)
  if (typed && outputNameTaken(name, transcoded)) throw new Error(`"${name}" already exists in this library — choose another name.`)
  const { width, height } = transcodeDimensions(video, targetHeight, targetWidth)
  const res = await fetch('/api/flashtalking/video-encode', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      library_id: libraryId,
      video_source: video.videoSource,
      name,
      width,
      height,
      settings: cleanTranscodeSettings(settings),
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Encode failed')
  // Follow the job until Flashtalking reports it finished (see transcodeJobStore).
  trackTranscodeJob({ jobId: data.jobId, name, videoId: video.id, libraryId })
  return name
}
