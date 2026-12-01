import React, { useState, useRef, useCallback, useEffect } from 'react'
import { useUiStore } from '../../store/uiStore.js'
import { useAuthStore } from '../../store/authStore.js'
import { startTranscode } from '../../utils/videoTranscode.js'
import VideoLibraryModal from './VideoLibraryModal.jsx'

const MAX_FILE_MB = 100
const SIZE_WARNING_MB = 10

// Standalone video upload/transcode manager, opened from the header — lets an admin
// stock the Creative Library with transcoded videos without first dropping a video
// element onto the canvas (VideoProperties.jsx has the element-bound equivalent).
export default function VideoAssetsModal({ onClose }) {
  const { ftLibrary } = useUiStore()
  const { token } = useAuthStore()
  const fileRef = useRef(null)

  const [uploadStatus, setUploadStatus] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [fileInfo, setFileInfo] = useState(null)
  const [uploaded, setUploaded] = useState([])
  const [transcoded, setTranscoded] = useState([])
  const [listLoading, setListLoading] = useState(false)
  const [encodingId, setEncodingId] = useState(null)

  const authHeader = { Authorization: `Bearer ${token}` }

  const refreshLists = useCallback(async () => {
    if (!ftLibrary) return
    setListLoading(true)
    try {
      const res = await fetch(`/api/flashtalking/videos?library_id=${ftLibrary.id}`, { headers: authHeader })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load videos')
      setUploaded(data.uploaded || [])
      setTranscoded(data.transcoded || [])
    } catch (err) {
      setUploadStatus({ type: 'error', message: err.message })
    } finally {
      setListLoading(false)
    }
  }, [ftLibrary, token])

  useEffect(() => {
    refreshLists()
  }, [refreshLists])

  const handleFileChange = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const sizeMb = (file.size / 1024 / 1024).toFixed(1)
    setFileInfo({ name: file.name, sizeMb })
    setUploadStatus(
      parseFloat(sizeMb) > MAX_FILE_MB
        ? { type: 'error', message: `File is ${sizeMb} MB — max allowed is ${MAX_FILE_MB} MB` }
        : parseFloat(sizeMb) > SIZE_WARNING_MB
        ? { type: 'warn', message: `Large source file (${sizeMb} MB). Consider trimming to keep encoded output under 2.5 MB.` }
        : null
    )
  }

  const handleUpload = async () => {
    const file = fileRef.current?.files?.[0]
    if (!file || !ftLibrary) return
    if (file.size / 1024 / 1024 > MAX_FILE_MB) return

    setUploading(true)
    setUploadStatus({ type: 'info', message: 'Uploading video…' })

    try {
      const form = new FormData()
      form.append('file', file, file.name)
      form.append('filename', file.name)
      form.append('library_id', String(ftLibrary.id))

      const uploadRes = await fetch('/api/flashtalking/video-upload', {
        method: 'POST',
        headers: authHeader,
        body: form,
      })
      const uploadData = await uploadRes.json()
      if (!uploadRes.ok) throw new Error(uploadData.error || 'Upload failed')

      setUploadStatus({ type: 'success', message: 'Uploaded — ready to transcode below.' })
      fileRef.current.value = ''
      setFileInfo(null)
      await refreshLists()
    } catch (err) {
      setUploadStatus({ type: 'error', message: err.message })
    } finally {
      setUploading(false)
    }
  }

  // `options` carries the Advanced panel's output name and encode settings.
  const handleTranscode = async (video, targetHeight, qualityLabel, targetWidth, options = {}) => {
    if (!ftLibrary) return
    setEncodingId(video.id)
    setUploadStatus({ type: 'info', message: `Encoding ${video.name}…` })
    try {
      const name = await startTranscode({
        token, libraryId: ftLibrary.id, video, targetHeight, qualityLabel, targetWidth, transcoded,
        outputName: options.outputName, settings: options.settings,
      })
      // Encoding can take a while on FT's side — don't block on it here. Refresh the
      // library periodically; the video will show up under Transcoded once ready.
      setUploadStatus({ type: 'success', message: `Transcoding "${name}" started — it will appear under Transcoded once FT finishes.` })
      setTimeout(refreshLists, 15000)
      setTimeout(refreshLists, 45000)
      setTimeout(refreshLists, 90000)
      return name
    } catch (err) {
      setUploadStatus({ type: 'error', message: err.message })
      return null
    } finally {
      setEncodingId(null)
    }
  }

  // No canvas element to bind to here — clicking a transcoded video just copies its
  // FT video reference so it can be pasted into an element's Video URL field.
  const handleCopyReference = (video) => {
    const nameBase = video.name.replace(/\.[^.]+$/, '')
    const ref = `${ftLibrary.id}/${nameBase}`
    navigator.clipboard?.writeText(ref).catch(() => {})
    setUploadStatus({ type: 'success', message: `Copied reference "${ref}" to clipboard.` })
  }

  if (!ftLibrary) {
    return (
      <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
        <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 w-full max-w-sm shadow-2xl text-center">
          <p className="text-sm text-gray-300 mb-4">Select a Creative Library in the toolbar first.</p>
          <button onClick={onClose} className="bg-gray-700 hover:bg-gray-600 text-white px-4 py-1.5 rounded text-sm">Close</button>
        </div>
      </div>
    )
  }

  return (
    <VideoLibraryModal
      onClose={onClose}
      libraryName={ftLibrary?.name}
      uploaded={uploaded}
      transcoded={transcoded}
      loading={listLoading}
      onRefresh={refreshLists}
      onTranscode={handleTranscode}
      encodingId={encodingId}
      onSelectTranscoded={handleCopyReference}
      selectedVideoUrl={null}
      libraryId={ftLibrary?.id}
      fileRef={fileRef}
      fileInfo={fileInfo}
      uploading={uploading}
      uploadStatus={uploadStatus}
      onFileChange={handleFileChange}
      onUpload={handleUpload}
    />
  )
}
