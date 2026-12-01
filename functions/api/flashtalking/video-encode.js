const FT_BASE = 'https://api.flashtalking.net/crm/v1'

export async function onRequestPost({ request, env }) {
  const session = await getSession(request, env)
  if (!session) return json({ error: 'Unauthorized' }, 401)

  if (!env.FT_EMAIL || !env.FT_PASSWORD) {
    return json({ error: 'Flashtalking credentials not configured' }, 500)
  }

  const body = await request.json()
  const { library_id: libraryId, video_source: videoSource, width, height } = body
  // No spaces in output names (each becomes "_"), and no "/" or "\", since the
  // name is used as the path in "<library>/<name>". Mirrors sanitizeOutputName in
  // src/utils/videoTranscode.js, re-applied here so nothing else can bypass it.
  const name = String(body.name ?? '').trim().replace(/\s/g, '_').replace(/[/\\]/g, '')
  const settings = cleanSettings(body.settings)

  if (!libraryId) return json({ error: 'library_id is required' }, 400)
  if (!videoSource) return json({ error: 'video_source is required' }, 400)
  if (!name) return json({ error: 'name is required' }, 400)

  const basic = btoa(`${env.FT_EMAIL}:${env.FT_PASSWORD}`)
  const authHeader = { Authorization: `Basic ${basic}` }

  const buildRequest = (frameRate) => {
    const item = {
      advvast: false,
      name,
      type: 'job:encode_video',
      overwrite: false,
      videoSource: String(videoSource),
    }
    if (width) item.width = Number(width)
    if (height) item.height = Number(height)
    if (width && height) {
      const encode = {
        width: Number(width),
        height: Number(height),
        audio_bitrate: settings.audioBitrate,
        audio_gain: settings.audioGain,
        video_bitrate: settings.videoBitrate,
        audio_sample_rate: String(settings.audioSampleRate),
        audio_loudness_level: 0,
      }
      // Frame rate "unchanged" leaves the field out so the source's own rate is kept.
      if (frameRate !== undefined) encode.frame_rate = frameRate
      item.customEncodes = [encode]
    }
    return { advvast: false, overwrite: false, type: 'job:encode_video', items: [item] }
  }
  const send = (requestBody) => fetch(`${FT_BASE}/creative-libraries/${libraryId}/asset/video/encode-many`, {
    method: 'POST',
    headers: { ...authHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  })

  let requestBody = buildRequest(settings.frameRate ?? undefined)
  let encodeRes = await send(requestBody)
  // Flashtalking's schema isn't published. If it refuses an encode with no frame rate,
  // try once more with 0, the other usual way of saying "keep the source's rate".
  // A rejected request creates nothing, so the retry can't produce a duplicate.
  if (!encodeRes.ok && settings.frameRate == null && encodeRes.status >= 400 && encodeRes.status < 500 && width && height) {
    requestBody = buildRequest(0)
    encodeRes = await send(requestBody)
  }

  if (!encodeRes.ok) {
    const text = await encodeRes.text()
    return json({ error: `FT encode-many failed: ${encodeRes.status}`, detail: text, sent: requestBody }, 502)
  }

  const encodeData = await encodeRes.json()
  const encodeJob = Array.isArray(encodeData?.items) ? encodeData.items[0] : (Array.isArray(encodeData) ? encodeData[0] : encodeData)
  const jobId = encodeJob?.id || encodeJob?.jobId
  if (!jobId) {
    return json({ error: 'Unexpected FT encode response', detail: encodeData }, 502)
  }

  // Return jobId immediately — client polls /api/flashtalking/video-job for status
  return json({ ok: true, jobId, phase: 'encode' })
}

// The encode settings the client sends (see src/utils/videoTranscode.js), checked
// again here. Anything missing or out of range falls back to the preferred value.
const DEFAULTS = { videoBitrate: 700, audioBitrate: 96, audioSampleRate: 32000, audioGain: 0, frameRate: null }
const AUDIO_BITRATES = [32, 48, 64, 96, 128, 160, 192, 256, 320]
const AUDIO_SAMPLE_RATES = [22050, 32000, 44100, 48000]
const AUDIO_GAINS = [-10, -6, -3, 0, 3, 6, 10]
const FRAME_RATES = [15, 23.976, 24, 25, 29.97, 30, 50, 60]
function cleanSettings(s) {
  s = s && typeof s === 'object' ? s : {}
  const pick = (v, list, fallback) => (list.includes(Number(v)) ? Number(v) : fallback)
  const vb = Math.round(Number(s.videoBitrate))
  return {
    videoBitrate: vb >= 100 && vb <= 10000 ? vb : DEFAULTS.videoBitrate,
    audioBitrate: pick(s.audioBitrate, AUDIO_BITRATES, DEFAULTS.audioBitrate),
    audioSampleRate: pick(s.audioSampleRate, AUDIO_SAMPLE_RATES, DEFAULTS.audioSampleRate),
    audioGain: pick(s.audioGain, AUDIO_GAINS, DEFAULTS.audioGain),
    frameRate: s.frameRate == null || s.frameRate === '' ? null : pick(s.frameRate, FRAME_RATES, null),
  }
}

async function getSession(request, env) {
  const token = getBearerToken(request)
  if (!token) return null
  const now = Math.floor(Date.now() / 1000)
  return env.DB.prepare(
    'SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?'
  ).bind(token, now).first()
}

function getBearerToken(request) {
  const auth = request.headers.get('Authorization') || ''
  return auth.startsWith('Bearer ') ? auth.slice(7) : null
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
