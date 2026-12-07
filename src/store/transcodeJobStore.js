import { create } from 'zustand'
import { useAuthStore } from './authStore.js'

// Tracks Flashtalking transcode jobs from the moment one is started until Flashtalking
// says it finished or failed. Flashtalking doesn't push notifications to us, so each
// job is polled through /api/flashtalking/video-job (which reads FT's /jobs/{id}).
//
// The polling lives here, at module level, not in the Video Library window: closing
// the window (or the video layer's panel) must not stop a job from being followed,
// and TranscodeNotices (rendered once by App) reports the outcome wherever you are.
// Session-only: a page reload forgets running jobs (they still finish on FT's side
// and show up in the library's Transcoded list).

const FAST_MS = 5000        // poll interval for the first two minutes
const SLOW_MS = 15000       // then every 15 s
const GIVE_UP_MS = 30 * 60 * 1000

export const useTranscodeJobs = create((set, get) => ({
  // jobId -> { jobId, name, videoId, libraryId, status: 'running'|'done'|'failed'|'unknown',
  //            startedAt, endedAt, sizeMb, oversized, error, seen }
  jobs: {},
  update: (jobId, patch) => set((s) => ({ jobs: { ...s.jobs, [jobId]: { ...s.jobs[jobId], ...patch } } })),
  dismiss: (jobId) => set((s) => ({ jobs: { ...s.jobs, [jobId]: { ...s.jobs[jobId], seen: true } } })),
}))

function notifyBrowser(job) {
  // Only when the tab is in the background and permission was already given — the
  // in-app notice covers everything else.
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return
    const body = job.status === 'done'
      ? `${job.name} is ready${job.sizeMb ? ` (${job.sizeMb} MB)` : ''}.`
      : job.status === 'failed' ? `${job.name} failed to transcode.` : `${job.name}: no result yet — check the library.`
    new Notification('Flashtalking transcode', { body })
  } catch { /* notifications unavailable */ }
}

async function poll(jobId) {
  const { jobs, update } = useTranscodeJobs.getState()
  const job = jobs[jobId]
  if (!job || job.status !== 'running') return
  const elapsed = Date.now() - job.startedAt
  if (elapsed > GIVE_UP_MS) {
    update(jobId, { status: 'unknown', endedAt: Date.now(), error: 'Still not finished after 30 minutes — check the library later.' })
    notifyBrowser(useTranscodeJobs.getState().jobs[jobId])
    return
  }
  let next = elapsed < 120000 ? FAST_MS : SLOW_MS
  try {
    const token = useAuthStore.getState().token
    const res = await fetch(`/api/flashtalking/video-job?job_id=${encodeURIComponent(jobId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.ok) {
      update(jobId, { status: 'done', endedAt: Date.now(), sizeMb: data.sizeMb, oversized: !!data.oversized })
      notifyBrowser(useTranscodeJobs.getState().jobs[jobId])
      return
    }
    if (res.ok && !data.pending) {
      update(jobId, { status: 'failed', endedAt: Date.now(), error: data.error || 'Flashtalking reported the job failed.' })
      notifyBrowser(useTranscodeJobs.getState().jobs[jobId])
      return
    }
    // Pending, or a temporary error reading the status: keep polling (more slowly
    // on errors) until the give-up time.
    if (!res.ok) next = SLOW_MS
  } catch {
    next = SLOW_MS
  }
  setTimeout(() => poll(jobId), next)
}

export function trackTranscodeJob({ jobId, name, videoId, libraryId }) {
  if (!jobId) return
  useTranscodeJobs.getState().update(jobId, {
    jobId, name, videoId, libraryId, status: 'running', startedAt: Date.now(), seen: false,
  })
  setTimeout(() => poll(jobId), FAST_MS)
}

// Asked on a click (browsers only allow the prompt from a user action). Declining
// just means the in-app notice is used alone.
export function askForTranscodeNotifications() {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission()
  } catch { /* unavailable */ }
}

export function formatElapsed(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}
