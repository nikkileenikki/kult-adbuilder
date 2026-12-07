import React, { useState, useEffect } from 'react'
import useEscapeKey from '../../hooks/useEscapeKey.js'
import {
  TRANSCODE_DEFAULTS, VIDEO_BITRATE_RANGE, AUDIO_BITRATES, AUDIO_SAMPLE_RATES, AUDIO_GAINS, FRAME_RATES,
  MAX_TRANSCODE_SIDE, cleanTranscodeSettings, isDefaultTranscodeSettings, describeTranscodeSettings,
  sanitizeOutputName, outputNameTaken, defaultTranscodeSize, validTranscodeSize,
} from '../../utils/videoTranscode.js'
import { useTranscodeJobs, askForTranscodeNotifications, formatElapsed } from '../../store/transcodeJobStore.js'

const inputCls = 'bg-gray-700 text-gray-200 text-xs rounded px-1.5 py-1 border border-gray-600 w-full'

function Field({ label, children }) {
  return (
    <label className="block min-w-0">
      <span className="block text-[11px] text-gray-400 mb-0.5 truncate">{label}</span>
      {children}
    </label>
  )
}

// Output width × height. With the ratio locked, editing one side recalculates the
// other from a fixed ratio (the source video's, or whatever the size was when the
// lock was turned on), never from the other field's last rounded value, which would
// make the ratio drift a little on every keystroke.
function SizeFields({ video, size, onSize }) {
  const { width, height, locked, ratio } = size
  const setWidth = (v) => {
    const w = v === '' ? '' : Number(v)
    onSize({ ...size, width: w, height: locked && w > 0 && ratio ? Math.max(1, Math.round(w / ratio)) : height })
  }
  const setHeight = (v) => {
    const h = v === '' ? '' : Number(v)
    onSize({ ...size, height: h, width: locked && h > 0 && ratio ? Math.max(1, Math.round(h * ratio)) : width })
  }
  const toggleLock = () => {
    const r = width > 0 && height > 0 ? width / height : ratio
    onSize({ ...size, locked: !locked, ratio: r })
  }
  const canUseSource = video.width && video.height && !(width === video.width && height === video.height)
  return (
    <div>
      <span className="block text-[11px] text-gray-400 mb-0.5">Dimensions (px)</span>
      <div className="flex items-center gap-1.5">
        <input
          type="number" min={2} max={MAX_TRANSCODE_SIDE} value={width} aria-label="Width"
          onChange={(e) => setWidth(e.target.value)} className={inputCls}
        />
        <span className="text-gray-500 text-xs">×</span>
        <input
          type="number" min={2} max={MAX_TRANSCODE_SIDE} value={height} aria-label="Height"
          onChange={(e) => setHeight(e.target.value)} className={inputCls}
        />
        <button
          type="button"
          onClick={toggleLock}
          aria-pressed={locked}
          aria-label={locked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
          title={locked ? 'Aspect ratio locked — click to set width and height freely' : 'Aspect ratio unlocked — click to lock it'}
          className={`w-7 h-6 rounded shrink-0 flex items-center justify-center ${locked ? 'text-purple-300 bg-purple-900/40' : 'text-gray-400 hover:text-white hover:bg-gray-700'}`}
        >
          <i className={`fa-solid ${locked ? 'fa-lock' : 'fa-lock-open'}`} style={{ fontSize: 10 }} />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 mt-0.5">
        <span className="text-[11px] text-gray-500">
          {video.width && video.height ? `Source ${video.width}×${video.height}. Rounded to even numbers.` : 'Source size unknown — enter the size to transcode to.'}
        </span>
        {canUseSource && (
          <button
            type="button"
            onClick={() => onSize({ ...size, width: video.width, height: video.height, ratio: video.width / video.height })}
            className="text-[11px] text-purple-300 hover:text-purple-200 shrink-0"
          >
            Use source size
          </button>
        )}
      </div>
    </div>
  )
}

// The five encode settings.
function EncodeFields({ settings, onSettings }) {
  const set = (k, v) => onSettings({ ...settings, [k]: v })
  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label="Video bitrate (kbps)">
        <input
          type="number"
          min={VIDEO_BITRATE_RANGE.min}
          max={VIDEO_BITRATE_RANGE.max}
          step={50}
          value={settings.videoBitrate}
          onChange={(e) => set('videoBitrate', e.target.value === '' ? '' : Number(e.target.value))}
          onBlur={() => onSettings(cleanTranscodeSettings(settings))}
          className={inputCls}
        />
      </Field>
      <Field label="Audio bitrate (kbps)">
        <select value={settings.audioBitrate} onChange={(e) => set('audioBitrate', Number(e.target.value))} className={inputCls}>
          {AUDIO_BITRATES.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </Field>
      <Field label="Audio sample rate">
        <select value={settings.audioSampleRate} onChange={(e) => set('audioSampleRate', Number(e.target.value))} className={inputCls}>
          {AUDIO_SAMPLE_RATES.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </Field>
      <Field label="Audio gain">
        <select value={settings.audioGain} onChange={(e) => set('audioGain', Number(e.target.value))} className={inputCls}>
          {AUDIO_GAINS.map((v) => <option key={v} value={v}>{v === 0 ? 'Unchanged' : `${v > 0 ? '+' : ''}${v} dB`}</option>)}
        </select>
      </Field>
      <Field label="Frame rate">
        <select
          value={settings.frameRate ?? ''}
          onChange={(e) => set('frameRate', e.target.value === '' ? null : Number(e.target.value))}
          className={inputCls}
        >
          <option value="">Unchanged</option>
          {FRAME_RATES.map((v) => <option key={v} value={v}>{v} fps</option>)}
        </select>
      </Field>
    </div>
  )
}

// One uploaded video's output name, size and encode settings, shown under its row.
function VideoSettings({ video, opts, onChange, nameTaken, onStart, onCancel, startDisabled, startTitle, encoding }) {
  const preferred = isDefaultTranscodeSettings(opts.settings)
  return (
    <div className="bg-gray-900/60 border border-gray-700 rounded px-2.5 py-2 mt-1 space-y-2" data-video-settings={video.id}>
      <Field label="Output name">
        <input
          type="text"
          value={opts.name}
          onChange={(e) => onChange({ ...opts, name: sanitizeOutputName(e.target.value) })}
          placeholder="Automatic — e.g. my_video-854x480-1"
          spellCheck={false}
          className={`bg-gray-700 text-gray-200 text-xs rounded px-2 py-1 border w-full ${nameTaken ? 'border-red-500' : 'border-gray-600'}`}
        />
        <span className={`block text-[11px] mt-0.5 ${nameTaken ? 'text-red-400' : 'text-gray-500'}`}>
          {nameTaken
            ? 'A transcoded video with this name already exists — choose another name.'
            : 'Spaces become underscores. Leave empty for an automatic name.'}
        </span>
      </Field>
      <SizeFields video={video} size={opts.size} onSize={(size) => onChange({ ...opts, size })} />
      <EncodeFields settings={opts.settings} onSettings={(s) => onChange({ ...opts, settings: s })} />
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-700/60">
        <button
          type="button"
          onClick={() => onChange({ ...opts, settings: { ...TRANSCODE_DEFAULTS } })}
          disabled={preferred}
          className="text-[11px] text-purple-300 hover:text-purple-200 disabled:text-gray-600"
        >
          Reset to preferred
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          <button type="button" onClick={onCancel} className="text-xs text-gray-300 hover:text-white px-2 py-1">
            Cancel
          </button>
          <button
            type="button"
            onClick={onStart}
            disabled={startDisabled}
            title={startTitle}
            className="text-xs rounded px-2.5 py-1 bg-purple-600 hover:bg-purple-500 text-white font-medium disabled:opacity-40"
          >
            {encoding ? 'Starting…' : 'Start transcode'}
          </button>
        </div>
      </div>
    </div>
  )
}

// The latest transcode job of an uploaded video, as reported by Flashtalking.
function JobStatus({ job }) {
  if (!job) return null
  if (job.status === 'running') {
    return (
      <p className="text-[11px] text-sky-300 truncate" data-job-status="running">
        <i className="fa-solid fa-spinner fa-spin mr-1" style={{ fontSize: 9 }} />
        Transcoding {job.name}… {formatElapsed(Date.now() - job.startedAt)}
      </p>
    )
  }
  if (job.status === 'done') {
    return (
      <p className={`text-[11px] truncate ${job.oversized ? 'text-yellow-300' : 'text-green-400'}`} data-job-status="done">
        <i className="fa-solid fa-check mr-1" style={{ fontSize: 9 }} />
        {job.name} ready{job.sizeMb ? ` · ${job.sizeMb} MB` : ''}{job.oversized ? ' (over 2.5 MB)' : ''} · took {formatElapsed(job.endedAt - job.startedAt)}
      </p>
    )
  }
  return (
    <p className="text-[11px] text-red-400 truncate" data-job-status={job.status} title={job.error}>
      <i className="fa-solid fa-triangle-exclamation mr-1" style={{ fontSize: 9 }} />
      {job.name}: {job.status === 'failed' ? 'transcode failed' : 'no result yet'} — {job.error}
    </p>
  )
}

function Modal({ children }) {
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 w-full max-w-3xl shadow-2xl max-h-[85vh] flex flex-col">
        {children}
      </div>
    </div>
  )
}

function VideoRow({ video, actionLabel, onAction, actionDisabled, actionTitle, highlight, note, controls, children }) {
  return (
    <div className="bg-gray-800 rounded px-3 py-2" data-video-row={video.id}>
      <div className="flex items-center justify-between">
        <div className="min-w-0 mr-3 flex-1">
          <p className="text-sm text-gray-200 truncate">{video.name}</p>
          <p className="text-xs text-gray-500">
            {video.width && video.height ? `${video.width}×${video.height} · ` : ''}
            {video.sizeMb ? `${video.sizeMb} MB` : ''}
            {video.sizeMb && video.createdAt ? ' · ' : ''}
            {video.createdAt ? new Date(video.createdAt).toLocaleString() : ''}
          </p>
          {note}
        </div>
        {controls}
        <button
          onClick={() => onAction(video)}
          disabled={actionDisabled}
          title={actionTitle}
          className={`text-xs rounded px-2.5 py-1 shrink-0 disabled:opacity-40 ${
            highlight ? 'bg-green-700 text-white' : 'bg-purple-700 hover:bg-purple-600 text-white'
          }`}
        >
          {actionLabel}
        </button>
      </div>
      {children}
    </div>
  )
}

const MAX_FILE_MB = 100

// What a video is transcoded with until its settings (cog) are changed: the preferred
// encode settings, at its default size.
function initialOpts(video) {
  const { width, height } = defaultTranscodeSize(video)
  return {
    name: '',
    settings: { ...TRANSCODE_DEFAULTS },
    size: { width, height, locked: true, ratio: video.width && video.height ? video.width / video.height : null },
  }
}

export default function VideoLibraryModal({
  onClose,
  libraryName,
  uploaded,
  transcoded,
  loading,
  onRefresh,
  onTranscode,
  encodingId,
  onSelectTranscoded,
  selectedVideoUrl,
  libraryId,
  fileRef,
  fileInfo,
  uploading,
  uploadStatus,
  onFileChange,
  onUpload,
}) {
  // Per uploaded video: { name, settings, size }. Created on first use.
  const [videoOpts, setVideoOpts] = useState({})
  const [openSettingsId, setOpenSettingsId] = useState(null)
  const optsFor = (v) => videoOpts[v.id] || initialOpts(v)
  const setOptsFor = (id, opts) => setVideoOpts((all) => ({ ...all, [id]: opts }))
  useEscapeKey(onClose)

  // Transcode jobs started from this library (they're followed even after this
  // window closes — see transcodeJobStore).
  const jobs = useTranscodeJobs((s) => s.jobs)
  const libJobs = Object.values(jobs).filter((j) => String(j.libraryId) === String(libraryId))
  const latestJobFor = (videoId) => libJobs.filter((j) => j.videoId === videoId).sort((a, b) => b.startedAt - a.startedAt)[0]
  const anyRunning = libJobs.some((j) => j.status === 'running')
  const finishedCount = libJobs.filter((j) => j.status === 'done').length
  // Reload the lists whenever one of this library's jobs finishes, so the new video
  // appears under Transcoded straight away.
  useEffect(() => { if (finishedCount) onRefresh?.() }, [finishedCount]) // eslint-disable-line react-hooks/exhaustive-deps
  // Ticks the elapsed time shown on running jobs.
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!anyRunning) return undefined
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [anyRunning])

  const videoUrlFor = (v) => `${libraryId}/${v.name.replace(/\.[^.]+$/, '')}`
  const statusColor = {
    success: 'text-green-400',
    warn: 'text-yellow-400',
    error: 'text-red-400',
    info: 'text-gray-400',
  }

  return (
    <Modal>
      <div className="flex items-start justify-between mb-1 gap-3">
        <h2 className="text-white font-semibold text-sm flex items-center gap-2 shrink-0">
          <i className="fa-solid fa-film text-purple-400" />
          Video Library
        </h2>
        <div className="flex items-center gap-3 shrink-0">
          <button onClick={onRefresh} disabled={loading} className="text-gray-400 hover:text-white transition-colors">
            <i className={`fa-solid fa-rotate ${loading ? 'fa-spin' : ''}`} style={{ fontSize: 12 }} />
          </button>
          <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
      </div>

      <p className="text-xs text-gray-500 mb-4 break-words">
        Library: <span className="text-gray-300">{libraryName}</span>
      </p>

      <div className="bg-gray-800/60 border border-gray-700 rounded-lg p-3 mb-4 flex items-center gap-3">
        <input
          ref={fileRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          onChange={onFileChange}
          className="flex-1 min-w-0 text-xs text-gray-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:bg-gray-700 file:text-gray-200 hover:file:bg-gray-600 cursor-pointer"
        />
        <button
          onClick={onUpload}
          disabled={uploading || !fileInfo || (fileInfo && parseFloat(fileInfo.sizeMb) > MAX_FILE_MB)}
          className="bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white rounded px-3 py-1.5 text-xs font-medium transition-colors flex items-center justify-center gap-1.5 shrink-0"
        >
          <i className="fa-solid fa-cloud-arrow-up" style={{ fontSize: 11 }} />
          {uploading ? 'Uploading…' : 'Upload'}
        </button>
      </div>

      {(fileInfo || uploadStatus) && (
        <div className="mb-3 -mt-2 space-y-1">
          {fileInfo && <p className="text-xs text-gray-500">{fileInfo.name} · {fileInfo.sizeMb} MB</p>}
          {uploadStatus && (
            <p className={`text-xs ${statusColor[uploadStatus.type] || 'text-gray-400'}`}>
              {uploadStatus.type === 'info' && <i className="fa-solid fa-spinner fa-spin mr-1" style={{ fontSize: 10 }} />}
              {uploadStatus.message}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 overflow-y-auto pr-1">
        <div className="min-w-0">
          <p className="text-xs text-gray-400 mb-2 font-medium">Uploaded ({uploaded.length})</p>
          <div className="space-y-1.5">
            {uploaded.length === 0 && <p className="text-xs text-gray-600 italic">No uploaded videos yet.</p>}
            {uploaded.map((v) => {
              const opts = optsFor(v)
              const nameTaken = outputNameTaken(opts.name, transcoded)
              const sizeOk = validTranscodeSize(opts.size.width, opts.size.height)
              const open = openSettingsId === v.id
              const preferred = isDefaultTranscodeSettings(opts.settings)
              const sizeText = sizeOk ? `${opts.size.width}×${opts.size.height}` : 'No size set'
              return (
                <VideoRow
                  key={v.id}
                  video={v}
                  actionLabel={encodingId === v.id ? 'Starting…' : 'Transcode'}
                  actionDisabled={encodingId === v.id}
                  actionTitle={open ? 'Close the transcode settings' : 'Choose the transcode settings, then start'}
                  onAction={() => setOpenSettingsId(open ? null : v.id)}
                  note={(
                    <>
                      {!open && (
                        <p
                          className={`text-[11px] truncate ${opts.name || !preferred || !sizeOk ? 'text-purple-300' : 'text-gray-500'}`}
                          title={describeTranscodeSettings(opts.settings)}
                        >
                          {opts.name ? `→ ${opts.name} · ` : ''}{sizeText} · {preferred ? 'Preferred settings' : describeTranscodeSettings(opts.settings)}
                        </p>
                      )}
                      <JobStatus job={latestJobFor(v.id)} />
                    </>
                  )}
                >
                  {open && (
                    <VideoSettings
                      video={v}
                      opts={opts}
                      onChange={(o) => setOptsFor(v.id, o)}
                      nameTaken={nameTaken}
                      encoding={encodingId === v.id}
                      startDisabled={encodingId === v.id || nameTaken || !sizeOk}
                      startTitle={!sizeOk ? 'Set the output dimensions first' : nameTaken ? 'Choose another output name' : undefined}
                      onCancel={() => setOpenSettingsId(null)}
                      onStart={async () => {
                        askForTranscodeNotifications()
                        const used = cleanTranscodeSettings(opts.settings)
                        // Even numbers (H.264 needs them), rounded here so the automatic
                        // name matches the size actually encoded.
                        const even = (n) => Math.max(2, Math.round(Number(n) / 2) * 2)
                        const width = even(opts.size.width)
                        const height = even(opts.size.height)
                        const name = await onTranscode(v, height, `${width}x${height}`, width, { outputName: opts.name, settings: used })
                        // A name is used once: clear it so it can't be reused by mistake.
                        // The size and settings stay for next time.
                        if (name) {
                          setOptsFor(v.id, { ...opts, name: '', settings: used })
                          setOpenSettingsId(null)
                        }
                      }}
                    />
                  )}
                </VideoRow>
              )
            })}
          </div>
        </div>

        <div className="min-w-0">
          <p className="text-xs text-gray-400 mb-2 font-medium">Transcoded ({transcoded.length})</p>
          <div className="space-y-1.5">
            {transcoded.length === 0 && <p className="text-xs text-gray-600 italic">No transcoded videos yet.</p>}
            {transcoded.map((v) => (
              <VideoRow
                key={v.id}
                video={v}
                actionLabel={videoUrlFor(v) === selectedVideoUrl ? 'Selected' : 'Use'}
                highlight={videoUrlFor(v) === selectedVideoUrl}
                onAction={onSelectTranscoded}
              />
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}
