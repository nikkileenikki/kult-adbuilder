import React, { useEffect, useState } from 'react'
import { useTranscodeJobs, formatElapsed } from '../store/transcodeJobStore.js'

// Top-right notices for Flashtalking transcode jobs, shown wherever you are in the app
// (the Video Library window may be closed by the time a job finishes). Running jobs
// show progress; a finished job stays until dismissed, or 20 s for a success.
const DONE_VISIBLE_MS = 20000

export default function TranscodeNotices() {
  const jobs = useTranscodeJobs((s) => s.jobs)
  const dismiss = useTranscodeJobs((s) => s.dismiss)
  const [now, setNow] = useState(Date.now())
  const visible = Object.values(jobs)
    .filter((j) => !j.seen && (j.status !== 'done' || now - j.endedAt < DONE_VISIBLE_MS))
    .sort((a, b) => b.startedAt - a.startedAt)
  const active = visible.length > 0
  useEffect(() => {
    if (!active) return undefined
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  if (!active) return null

  return (
    <div className="fixed top-24 right-4 z-[60] w-80 space-y-2" aria-live="polite">
      {visible.map((j) => {
        const tone = j.status === 'running' ? 'border-sky-700' : j.status === 'done' ? (j.oversized ? 'border-yellow-600' : 'border-green-700') : 'border-red-700'
        return (
          <div key={j.jobId} className={`bg-gray-900/95 border ${tone} rounded-lg shadow-xl px-3 py-2 text-xs flex items-start gap-2`} data-transcode-notice={j.status}>
            <i className={`mt-0.5 fa-solid ${
              j.status === 'running' ? 'fa-spinner fa-spin text-sky-300'
                : j.status === 'done' ? (j.oversized ? 'fa-check text-yellow-300' : 'fa-check text-green-400')
                  : 'fa-triangle-exclamation text-red-400'
            }`} style={{ fontSize: 11 }} />
            <div className="min-w-0 flex-1">
              <p className="text-gray-100 truncate font-medium">{j.name}</p>
              <p className="text-gray-400">
                {j.status === 'running' && `Transcoding on Flashtalking… ${formatElapsed(now - j.startedAt)}`}
                {j.status === 'done' && `Ready in the library${j.sizeMb ? ` · ${j.sizeMb} MB` : ''}${j.oversized ? ' — over 2.5 MB' : ''} · took ${formatElapsed(j.endedAt - j.startedAt)}`}
                {j.status === 'failed' && `Transcode failed — ${j.error}`}
                {j.status === 'unknown' && j.error}
              </p>
            </div>
            {j.status !== 'running' && (
              <button onClick={() => dismiss(j.jobId)} aria-label="Dismiss" className="text-gray-500 hover:text-white shrink-0">
                <i className="fa-solid fa-xmark" style={{ fontSize: 11 }} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
