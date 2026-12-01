import React, { useState, useMemo, useRef, useEffect } from 'react'
import { useCanvasStore } from '../../store/canvasStore.js'
import { buildPreviewHtml } from '../../utils/exportBanner.js'
import {
  analyzeVideoExport, renderBannerVideo, downloadVideoBlob,
  VIDEO_FPS_CHOICES, DEFAULT_FPS,
} from '../../utils/exportVideo.js'
import useEscapeKey from '../../hooks/useEscapeKey.js'
import { useAuthStore } from '../../store/authStore.js'

// Renders the banner's animation to an MP4, for social/paid-social placements.
//
// This is a separate deliverable from the Flashtalking ZIP, not a replacement for it:
// a video can't carry clickthroughs, tracking or stop points, so the ZIP remains the
// only real ad. The warnings below exist so that's clear *before* someone renders and
// ships a file that quietly lost half the creative's behaviour.
export default function VideoExportModal({ onClose, bannerName }) {
  const { elements, groups, canvasWidth, canvasHeight, activeTemplate, animStopPoints, animDuration, animLoop } = useCanvasStore()

  // Lets the export fall back to fetching footage through the app's own server.
  const { token } = useAuthStore()
  const [fps, setFps] = useState(DEFAULT_FPS)
  // Off by default: sound is opt-in for each export.
  const [includeAudio, setIncludeAudio] = useState(false)
  const [status, setStatus] = useState('idle') // idle | working | done | error
  const [progress, setProgress] = useState({ phase: '', frame: 0, totalFrames: 0 })
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const abortRef = useRef(null)

  // Escape closes, but never mid-render — cancel explicitly so the iframe and encoder
  // get torn down instead of being orphaned behind a closed modal.
  useEscapeKey(() => { if (status !== 'working') onClose() })
  useEffect(() => () => abortRef.current?.abort(), [])

  const { warnings, blockers } = useMemo(
    () => analyzeVideoExport({ elements, animStopPoints }),
    [elements, animStopPoints]
  )

  // The file runs for the longer of the animation and the longest autoplay video
  // (renderBannerVideo makes the final call once the footage is loaded; this reads the
  // same numbers up front so the length and frame count shown here are right).
  const videoSeconds = useAutoplayVideoDurations(elements)
  const longestVideo = Math.max(0, ...Object.values(videoSeconds))
  // The animation runs Loop times in the real banner, so the video records every loop.
  const loops = Math.max(1, Math.round(Number(animLoop) || 1))
  const animSeconds = animDuration * loops
  const exportSeconds = Math.max(animSeconds, longestVideo)
  const videoSetsLength = longestVideo > animSeconds
  const totalFrames = Math.max(1, Math.round(exportSeconds * fps))
  // The sound switch only means something when there's footage to take sound from.
  const hasFootage = elements.some((el) => el.visible && el.type === 'video' && el.videoUrl)

  const run = async () => {
    setStatus('working')
    setError('')
    setResult(null)
    setProgress({ phase: 'loading', frame: 0, totalFrames })
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const html = await buildPreviewHtml({
        elements, groups, canvasWidth, canvasHeight,
        bannerName: bannerName || 'banner',
        activeTemplate, animStopPoints, animDuration, animLoop,
      })
      const out = await renderBannerVideo({
        html, elements, width: canvasWidth, height: canvasHeight, includeAudio, authToken: token,
        duration: animSeconds, fps,
        onProgress: setProgress,
        signal: controller.signal,
      })
      setResult(out)
      setStatus('done')
    } catch (err) {
      if (err?.name === 'AbortError') { setStatus('idle'); return }
      setError(err?.message || 'Video export failed.')
      setStatus('error')
    } finally {
      abortRef.current = null
    }
  }

  const pct = progress.totalFrames ? Math.round((progress.frame / progress.totalFrames) * 100) : 0
  const phaseLabel = {
    loading: 'Loading banner…',
    rendering: `Rendering frame ${progress.frame} of ${progress.totalFrames}`,
    audio: 'Mixing sound…',
    encoding: 'Finishing the file…',
  }[progress.phase] || 'Working…'

  return (
    <div
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-50"
      onMouseDown={(e) => { if (e.target === e.currentTarget && status !== 'working') onClose() }}
    >
      <div
        className="bg-gray-900 border border-gray-700 rounded-xl shadow-2xl flex flex-col w-[540px] max-w-[92vw]"
        style={{ maxHeight: '88vh' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-700 shrink-0">
          <div className="flex items-center gap-2">
            <i className="fa-solid fa-video text-rose-400" style={{ fontSize: 14 }} />
            <h2 className="text-sm font-semibold text-white">Export as Video</h2>
            <span className="text-xs text-gray-500">{canvasWidth}×{canvasHeight} · {fmtSeconds(exportSeconds)}</span>
          </div>
          <button
            onClick={onClose}
            disabled={status === 'working'}
            className="text-gray-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <i className="fa-solid fa-xmark" style={{ fontSize: 16 }} />
          </button>
        </div>

        <div className="flex-1 overflow-auto px-4 py-3 space-y-3">
          {blockers.map((b) => (
            <Notice key={b.id} tone="error" icon="fa-circle-exclamation" title={b.title} detail={b.detail} />
          ))}

          {!blockers.length && warnings.map((w) => (
            <Notice key={w.id} tone="warn" icon="fa-triangle-exclamation" title={w.title} detail={w.detail} />
          ))}

          {!blockers.length && !warnings.length && (
            <Notice
              tone="ok"
              icon="fa-circle-check"
              title="This banner renders cleanly to video"
              detail="The animation plays straight through with no stop points or interactive layers, so the video is a complete record of it."
            />
          )}

          {!blockers.length && (
            <div className="bg-gray-800/50 rounded-lg p-3 space-y-2">
              <div className="flex items-center gap-3">
                <label className="text-xs text-gray-400 w-20 shrink-0">Frame rate</label>
                <select
                  value={fps}
                  disabled={status === 'working'}
                  onChange={(e) => setFps(Number(e.target.value))}
                  className="bg-gray-800 rounded px-2 py-1.5 text-sm text-gray-100 disabled:opacity-50"
                >
                  {VIDEO_FPS_CHOICES.map((f) => <option key={f} value={f}>{f} fps</option>)}
                </select>
                <span className="text-xs text-gray-500">{totalFrames} frames</span>
              </div>
              <div className="flex items-start gap-3">
                <span className="text-xs text-gray-400 w-20 shrink-0">Length</span>
                <span className="text-xs text-gray-300 leading-relaxed">
                  {fmtSeconds(exportSeconds)}
                  <span className="block text-gray-500">
                    {videoSetsLength
                      ? `Set by the video, which is longer than the ${fmtSeconds(animSeconds)} animation${loops > 1 ? ` (${loops} loops)` : ''}. The animation holds its last frame while the video finishes.`
                      : `The animation's length${loops > 1 ? ` — ${loops} loops of ${fmtSeconds(animDuration)}` : ''}${longestVideo ? ', longer than the video' : ''}.`}
                  </span>
                </span>
              </div>
              {hasFootage && (
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <span className="text-xs text-gray-400 w-20 shrink-0 pt-0.5">Sound</span>
                  <span className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={includeAudio}
                      disabled={status === 'working'}
                      onChange={(e) => setIncludeAudio(e.target.checked)}
                      className="mt-0.5 w-3.5 h-3.5 accent-rose-500"
                    />
                    <span className="text-xs text-gray-300 leading-relaxed">
                      Include the video layers' sound
                      <span className="block text-gray-500">
                        Included even where the layer is muted in the banner — browsers only allow
                        autoplay without sound, but a video file has no such restriction.
                      </span>
                    </span>
                  </span>
                </label>
              )}
              <p className="text-xs text-gray-500 leading-relaxed">
                Every frame is rendered from the timeline directly, so the result is frame-accurate
                no matter how long the render takes. Larger banners and higher frame rates simply
                take longer.
              </p>
            </div>
          )}

          {status === 'working' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-gray-400">
                <span>{phaseLabel}</span>
                <span>{pct}%</span>
              </div>
              <div className="h-1.5 bg-gray-800 rounded overflow-hidden">
                <div className="h-full bg-rose-500 transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}

          {status === 'error' && (
            <Notice tone="error" icon="fa-circle-exclamation" title="Export failed" detail={error} />
          )}

          {status === 'done' && result && (
            <>
              <Notice
                tone="ok"
                icon="fa-circle-check"
                title={`Rendered ${result.frames} frames at ${result.fps} fps`}
                detail={
                  result.codecLabel === 'H.264'
                    ? `${result.width}×${result.height} H.264 MP4 — ready for any social platform or editor.`
                    : `${result.width}×${result.height} ${result.codecLabel} MP4. This browser can't encode H.264, so the file uses ${result.codecLabel} instead — it plays in Chrome but some platforms and editors won't accept it. Export from Chrome or Edge for an H.264 file.`
                }
              />
              {result.audioCodecLabel && (
                <Notice
                  tone="ok"
                  icon="fa-volume-high"
                  title={`Sound included from ${result.audioSources} video layer${result.audioSources > 1 ? 's' : ''}`}
                  detail={
                    result.audioCodecLabel === 'AAC'
                      ? 'AAC audio — plays everywhere.'
                      : `${result.audioCodecLabel} audio. This browser can't encode AAC, so the soundtrack uses ${result.audioCodecLabel} — it plays in browsers and on social platforms, but QuickTime and some editors won't open it. Export from Chrome on Windows or Mac for AAC.`
                  }
                />
              )}
              {includeAudio && hasFootage && !result.audioCodecLabel && !result.audioUnavailable && (
                <Notice
                  tone="warn"
                  icon="fa-volume-xmark"
                  title="No sound in this file"
                  detail="None of the autoplaying video layers has a soundtrack, so there was nothing to include. Click-to-play videos never start in the banner, so their sound isn't recorded either."
                />
              )}
              {result.audioUnavailable && (
                <Notice
                  tone="warn"
                  icon="fa-volume-xmark"
                  title="This browser can't encode sound"
                  detail="The video was exported without its soundtrack. Export from Chrome or Edge to include sound."
                />
              )}
              {(result.failedVideos || []).map((f) => (
                <Notice
                  key={f.url}
                  tone="warn"
                  icon="fa-triangle-exclamation"
                  title={`"${f.name}" could not be loaded — that area is blank in the file`}
                  detail={
                    <>
                      {FAILURE_REASONS[f.reason] ||
                        (/^http-\d+$/.test(f.reason)
                          ? `Flashtalking's CDN refused this file (HTTP ${f.reason.slice(5)}).`
                          : FAILURE_REASONS.unreadable)}
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block mt-1.5 font-mono text-[11px] text-sky-300 hover:text-sky-200 break-all select-text"
                      >
                        {f.url}
                      </a>
                    </>
                  }
                />
              ))}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-gray-700 shrink-0">
          {status === 'working' ? (
            <button
              onClick={() => abortRef.current?.abort()}
              className="px-3 py-1.5 rounded text-xs bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700"
            >
              Cancel
            </button>
          ) : (
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded text-xs bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700"
            >
              Close
            </button>
          )}

          {status === 'done' && result ? (
            <button
              onClick={() => downloadVideoBlob(result.blob, bannerName)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-green-600 hover:bg-green-700 text-white"
            >
              <i className="fa-solid fa-download" style={{ fontSize: 11 }} /> Download .mp4
            </button>
          ) : (
            <button
              onClick={run}
              disabled={status === 'working' || !!blockers.length}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <i className={`fa-solid ${status === 'working' ? 'fa-spinner fa-spin' : 'fa-video'}`} style={{ fontSize: 11 }} />
              {status === 'error' ? 'Try again' : 'Render video'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// What each diagnosed failure means for the user, worded around what to do next.
const FAILURE_REASONS = {
  'not-found':
    "There's no video file at this address. The layer's Video URL doesn't match a file on Flashtalking's CDN — reselect the video from the library in the layer's properties.",
  blocked:
    "The video couldn't be downloaded, either directly or through the app's server. Check your connection and try again.",
  unreadable:
    'The file is there, but this browser could not play it. It may still be processing on Flashtalking, or be in a format the browser cannot decode.',
}

const TONES = {
  warn: { box: 'bg-amber-500/10 border-amber-500/30', icon: 'text-amber-400', title: 'text-amber-200' },
  error: { box: 'bg-red-500/10 border-red-500/30', icon: 'text-red-400', title: 'text-red-200' },
  ok: { box: 'bg-emerald-500/10 border-emerald-500/30', icon: 'text-emerald-400', title: 'text-emerald-200' },
}

function Notice({ tone, icon, title, detail }) {
  const t = TONES[tone] || TONES.warn
  return (
    <div className={`flex gap-2.5 rounded-lg border p-3 ${t.box}`}>
      <i className={`fa-solid ${icon} ${t.icon} mt-0.5 shrink-0`} style={{ fontSize: 13 }} />
      <div className="min-w-0">
        <div className={`text-xs font-semibold ${t.title}`}>{title}</div>
        <p className="text-xs text-gray-400 leading-relaxed mt-0.5">{detail}</p>
      </div>
    </div>
  )
}

const fmtSeconds = (sec) => `${Math.round(sec * 10) / 10}s`

// Reads each autoplay video layer's length from its file's metadata, keyed by layer id.
// A plain <video> with preload="metadata" is enough — nothing is drawn, so no CORS is
// needed — and only the header bytes are fetched. Click-to-play layers are skipped for
// the same reason the export skips them: they never start in the real banner.
function useAutoplayVideoDurations(elements) {
  const [durations, setDurations] = useState({})
  const layers = elements
    .filter((el) => el.visible && el.type === 'video' && el.videoUrl && el.playTrigger === 'autoplay')
    .map((el) => [el.id, el.videoUrl])
  const key = JSON.stringify(layers) // stable dependency, safe for any characters in names

  useEffect(() => {
    const list = JSON.parse(key)
    if (!list.length) { setDurations({}); return }
    let cancelled = false
    const probes = list.map(([id, ref]) => {
      const v = document.createElement('video')
      v.preload = 'metadata'
      v.muted = true
      v.onloadedmetadata = () => {
        if (!cancelled && Number.isFinite(v.duration)) setDurations((d) => ({ ...d, [id]: v.duration }))
      }
      v.src = `https://cdn.flashtalking.com/${ref}.mp4`
      return v
    })
    return () => { cancelled = true; probes.forEach((v) => { v.removeAttribute('src'); v.load() }) }
  }, [key])

  return durations
}
