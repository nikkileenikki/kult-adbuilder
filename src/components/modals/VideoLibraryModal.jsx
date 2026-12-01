import React, { useState, useRef, useEffect } from 'react'
import useEscapeKey from '../../hooks/useEscapeKey.js'
import {
  TRANSCODE_DEFAULTS, VIDEO_BITRATE_RANGE, AUDIO_BITRATES, AUDIO_SAMPLE_RATES, AUDIO_GAINS, FRAME_RATES,
  cleanTranscodeSettings, isDefaultTranscodeSettings, describeTranscodeSettings,
  sanitizeOutputName, outputNameTaken,
} from '../../utils/videoTranscode.js'

// The Advanced settings are remembered in this browser, so someone who always uses
// different settings doesn't have to re-enter them for every transcode.
const SETTINGS_KEY = 'kult_transcode_settings'
function loadSettings() {
  try { return cleanTranscodeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')) } catch { return { ...TRANSCODE_DEFAULTS } }
}

const selectCls = 'bg-gray-700 text-gray-200 text-xs rounded px-1.5 py-1 border border-gray-600 w-full'

function AdvancedField({ label, children }) {
  return (
    <label className="block min-w-0">
      <span className="block text-[11px] text-gray-400 mb-0.5">{label}</span>
      {children}
    </label>
  )
}

function AdvancedSettings({ open, onToggle, settings, onSettings, outputName, onOutputName, nameTaken }) {
  const set = (k, v) => onSettings({ ...settings, [k]: v })
  const isDefault = isDefaultTranscodeSettings(settings)
  return (
    <div className="bg-gray-800/60 border border-gray-700 rounded-lg mb-4">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs text-gray-300 hover:text-white"
      >
        <i className={`fa-solid fa-chevron-${open ? 'down' : 'right'} text-gray-500`} style={{ fontSize: 10 }} />
        <span className="font-medium shrink-0">Advanced transcode settings</span>
        {!open && (
          <span className="text-gray-500 truncate min-w-0">
            {outputName ? `${outputName} · ` : ''}{isDefault ? 'Preferred settings' : describeTranscodeSettings(settings)}
          </span>
        )}
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-3">
          <AdvancedField label="Output name">
            <input
              type="text"
              value={outputName}
              onChange={(e) => onOutputName(sanitizeOutputName(e.target.value))}
              placeholder="Automatic — e.g. my_video-480p-1"
              spellCheck={false}
              className={`bg-gray-700 text-gray-200 text-xs rounded px-2 py-1 border w-full ${nameTaken ? 'border-red-500' : 'border-gray-600'}`}
            />
            <span className={`block text-[11px] mt-0.5 ${nameTaken ? 'text-red-400' : 'text-gray-500'}`}>
              {nameTaken
                ? 'A transcoded video with this name already exists — choose another name.'
                : 'Spaces become underscores. Used for the next Transcode you click; leave empty for an automatic name.'}
            </span>
          </AdvancedField>
          <div className="grid grid-cols-5 gap-2">
            <AdvancedField label="Video bitrate (kbps)">
              <input
                type="number"
                min={VIDEO_BITRATE_RANGE.min}
                max={VIDEO_BITRATE_RANGE.max}
                step={50}
                value={settings.videoBitrate}
                onChange={(e) => set('videoBitrate', e.target.value === '' ? '' : Number(e.target.value))}
                onBlur={() => onSettings(cleanTranscodeSettings(settings))}
                className={selectCls}
              />
            </AdvancedField>
            <AdvancedField label="Audio bitrate (kbps)">
              <select value={settings.audioBitrate} onChange={(e) => set('audioBitrate', Number(e.target.value))} className={selectCls}>
                {AUDIO_BITRATES.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </AdvancedField>
            <AdvancedField label="Audio sample rate">
              <select value={settings.audioSampleRate} onChange={(e) => set('audioSampleRate', Number(e.target.value))} className={selectCls}>
                {AUDIO_SAMPLE_RATES.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </AdvancedField>
            <AdvancedField label="Audio gain">
              <select value={settings.audioGain} onChange={(e) => set('audioGain', Number(e.target.value))} className={selectCls}>
                {AUDIO_GAINS.map((v) => <option key={v} value={v}>{v === 0 ? 'Unchanged' : `${v > 0 ? '+' : ''}${v} dB`}</option>)}
              </select>
            </AdvancedField>
            <AdvancedField label="Frame rate">
              <select
                value={settings.frameRate ?? ''}
                onChange={(e) => set('frameRate', e.target.value === '' ? null : Number(e.target.value))}
                className={selectCls}
              >
                <option value="">Unchanged</option>
                {FRAME_RATES.map((v) => <option key={v} value={v}>{v} fps</option>)}
              </select>
            </AdvancedField>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-gray-500">Applies to every Transcode in this window. Remembered in this browser.</span>
            <button
              type="button"
              onClick={() => onSettings({ ...TRANSCODE_DEFAULTS })}
              disabled={isDefault}
              className="text-[11px] text-purple-300 hover:text-purple-200 disabled:text-gray-600 shrink-0"
            >
              Reset to preferred
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const QUALITY_OPTIONS = [
  { value: '240p', label: '240p', height: 240 },
  { value: '360p', label: '360p', height: 360 },
  { value: '480p', label: '480p', height: 480 },
  { value: 'custom', label: 'Custom', height: null },
]

function Modal({ children }) {
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 w-full max-w-3xl shadow-2xl max-h-[85vh] flex flex-col">
        {children}
      </div>
    </div>
  )
}

function VideoRow({ video, actionLabel, onAction, actionDisabled, highlight, ratioCheckbox }) {
  return (
    <div className="flex items-center justify-between bg-gray-800 rounded px-3 py-2">
      {ratioCheckbox}
      <div className="min-w-0 mr-3">
        <p className="text-sm text-gray-200 truncate">{video.name}</p>
        <p className="text-xs text-gray-500">
          {video.width && video.height ? `${video.width}×${video.height} · ` : ''}
          {video.sizeMb ? `${video.sizeMb} MB` : ''}
          {video.sizeMb && video.createdAt ? ' · ' : ''}
          {video.createdAt ? new Date(video.createdAt).toLocaleString() : ''}
        </p>
      </div>
      <button
        onClick={() => onAction(video)}
        disabled={actionDisabled}
        className={`text-xs rounded px-2.5 py-1 shrink-0 disabled:opacity-40 ${
          highlight ? 'bg-green-700 text-white' : 'bg-purple-700 hover:bg-purple-600 text-white'
        }`}
      >
        {actionLabel}
      </button>
    </div>
  )
}

const MAX_FILE_MB = 100
const SIZE_WARNING_MB = 10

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
  const [quality, setQuality] = useState('480p')
  const [customWidth, setCustomWidth] = useState(1920)
  const [customHeight, setCustomHeight] = useState(1080)
  const [ratioVideoId, setRatioVideoId] = useState(null)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [settings, setSettings] = useState(loadSettings)
  const [outputName, setOutputName] = useState('')
  const nameTaken = outputNameTaken(outputName, transcoded)
  useEffect(() => {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cleanTranscodeSettings(settings))) } catch { /* storage unavailable */ }
  }, [settings])
  useEscapeKey(onClose)

  // Linked width/height — editing one recalculates the other from a fixed aspect
  // ratio held here, not from the other field's last *rounded* value. Deriving from
  // the displayed (rounded) pair each time would compound rounding error on every
  // keystroke until the ratio visibly drifted from the original. Defaults to an
  // exact 16:9 (1920/1080) until a specific source video is picked for its ratio.
  const ratioRef = useRef(customWidth / customHeight)
  const onCustomWidthChange = (v) => {
    const w = Number(v)
    setCustomWidth(w)
    if (w > 0) setCustomHeight(Math.max(1, Math.round(w / ratioRef.current)))
  }
  const onCustomHeightChange = (v) => {
    const h = Number(v)
    setCustomHeight(h)
    if (h > 0) setCustomWidth(Math.max(1, Math.round(h * ratioRef.current)))
  }
  const pickRatioVideo = (video) => {
    if (!video.width || !video.height) return
    const isSame = ratioVideoId === video.id
    setRatioVideoId(isSame ? null : video.id)
    ratioRef.current = isSame ? 1920 / 1080 : video.width / video.height
    setCustomWidth(isSame ? 1920 : video.width)
    setCustomHeight(isSame ? 1080 : video.height)
  }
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

      <AdvancedSettings
        open={showAdvanced}
        onToggle={() => setShowAdvanced((v) => !v)}
        settings={settings}
        onSettings={setSettings}
        outputName={outputName}
        onOutputName={setOutputName}
        nameTaken={nameTaken}
      />

      <div className="grid grid-cols-2 gap-4 overflow-y-auto pr-1">
        <div className="min-w-0">
          <div className="flex items-center justify-between mb-2 gap-2">
            <p className="text-xs text-gray-400 font-medium">Uploaded ({uploaded.length})</p>
            <div className="flex items-center gap-1">
              {quality === 'custom' && (
                <>
                  <input
                    type="number"
                    min={1}
                    max={7680}
                    value={customWidth}
                    onChange={(e) => onCustomWidthChange(e.target.value)}
                    title="Target width in pixels — height adjusts automatically to keep the aspect ratio"
                    className="bg-gray-700 text-gray-200 text-xs rounded px-1.5 py-0.5 border border-gray-600 w-14"
                  />
                  <span className="text-gray-500 text-xs">×</span>
                  <input
                    type="number"
                    min={1}
                    max={4320}
                    value={customHeight}
                    onChange={(e) => onCustomHeightChange(e.target.value)}
                    title="Target height in pixels — width adjusts automatically to keep the aspect ratio"
                    className="bg-gray-700 text-gray-200 text-xs rounded px-1.5 py-0.5 border border-gray-600 w-14"
                  />
                </>
              )}
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value)}
                className="bg-gray-700 text-gray-200 text-xs rounded px-1.5 py-0.5 border border-gray-600"
              >
                {QUALITY_OPTIONS.map((q) => (
                  <option key={q.value} value={q.value}>{q.label}</option>
                ))}
              </select>
            </div>
          </div>
          {quality === 'custom' && (
            <p className="text-xs text-gray-500 mb-1.5 -mt-1">
              Check a video below to calculate the ratio from its own dimensions.
            </p>
          )}
          <div className="space-y-1.5">
            {uploaded.length === 0 && <p className="text-xs text-gray-600 italic">No uploaded videos yet.</p>}
            {uploaded.map((v) => (
              <VideoRow
                key={v.id}
                video={v}
                actionLabel={encodingId === v.id ? 'Encoding…' : 'Transcode'}
                actionDisabled={encodingId === v.id || nameTaken || (quality === 'custom' && !(customWidth > 0 && customHeight > 0))}
                onAction={async (video) => {
                  const q = QUALITY_OPTIONS.find((o) => o.value === quality)
                  const height = quality === 'custom' ? customHeight : q.height
                  const label = quality === 'custom' ? `${customWidth}x${customHeight}` : q.value
                  const width = quality === 'custom' ? customWidth : undefined
                  const cleaned = cleanTranscodeSettings(settings)
                  setSettings(cleaned)
                  const name = await onTranscode(video, height, label, width, { outputName, settings: cleaned })
                  // A name is used once: clear it so the next Transcode can't reuse it.
                  if (name && outputName) setOutputName('')
                }}
                ratioCheckbox={quality === 'custom' && v.width && v.height ? (
                  <input
                    type="checkbox"
                    checked={ratioVideoId === v.id}
                    onChange={() => pickRatioVideo(v)}
                    title="Use this video's dimensions to set the custom aspect ratio"
                    className="mr-2 w-3.5 h-3.5 shrink-0"
                  />
                ) : null}
              />
            ))}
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
