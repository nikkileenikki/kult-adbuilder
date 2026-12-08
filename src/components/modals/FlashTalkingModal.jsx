import React, { useState } from 'react'
import { useAuthStore } from '../../store/authStore.js'
import { useCanvasStore } from '../../store/canvasStore.js'
import { useUiStore } from '../../store/uiStore.js'
import { buildBannerZipBlob } from '../../utils/exportBanner.js'
import { buildSkinnerZipBlob } from '../../utils/exportSkinner.js'
import useEscapeKey from '../../hooks/useEscapeKey.js'

function Modal({ children }) {
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 w-full max-w-md shadow-2xl">
        {children}
      </div>
    </div>
  )
}

export default function FlashTalkingModal({ onClose, bannerName, politeLoad, sto, activeTemplate }) {
  const { token } = useAuthStore()
  const { elements, groups, canvasWidth, canvasHeight, animStopPoints, animDuration, animLoop, skinner } = useCanvasStore()
  const { ftLibrary } = useUiStore()
  useEscapeKey(onClose)

  const [publishing, setPublishing] = useState(false)
  const [status, setStatus] = useState(null)

  const handlePublish = async () => {
    setPublishing(true)
    setStatus(null)
    try {
      const filename = `${bannerName || 'banner'}.zip`
      const blob = skinner
        ? await buildSkinnerZipBlob(useCanvasStore.getState(), { bannerName })
        : await buildBannerZipBlob({ elements, groups, canvasWidth, canvasHeight, bannerName, politeLoad, sto, activeTemplate, animStopPoints, animDuration, animLoop })
      const form = new FormData()
      form.append('file', blob, filename)
      form.append('filename', filename)
      form.append('library_id', String(ftLibrary.id))

      const res = await fetch('/api/flashtalking/publish', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Publish failed')

      const action = data.action === 'overwritten' ? 'Overwritten' : 'Imported'
      setStatus({ type: 'success', message: `${action} successfully — Creative ID: ${data.creativeId}` })
    } catch (err) {
      setStatus({ type: 'error', message: err.message })
    } finally {
      setPublishing(false)
    }
  }

  return (
    <Modal>
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-white font-semibold text-sm flex items-center gap-2">
          <i className="fa-solid fa-cloud-arrow-up text-purple-400" />
          Publish to Flashtalking
        </h2>
        <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
          <i className="fa-solid fa-xmark" />
        </button>
      </div>

      <div className="space-y-4">
        <div className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5">
          <p className="text-xs text-gray-400 mb-0.5">Creative Library</p>
          <p className="text-sm text-white font-medium">{ftLibrary.name}</p>
          {ftLibrary.advertiserName && (
            <p className="text-xs text-gray-500 mt-0.5">{ftLibrary.advertiserName}</p>
          )}
        </div>

        <div className="border-t border-gray-700 pt-4">
          <p className="text-xs text-gray-500 mb-3">
            Banner: <span className="text-gray-300">{bannerName || 'banner'}.zip</span>
            <span className="ml-2 text-gray-500">({skinner ? 'Skinner' : `${canvasWidth}×${canvasHeight}`})</span>
          </p>
          <button
            onClick={handlePublish}
            disabled={publishing}
            className="w-full bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-medium transition-colors flex items-center justify-center gap-2"
          >
            <i className="fa-solid fa-cloud-arrow-up" style={{ fontSize: 13 }} />
            {publishing ? 'Publishing…' : 'Publish to Flashtalking'}
          </button>
        </div>

        {status && (
          <p className={`text-xs rounded-lg px-3 py-2 ${status.type === 'success' ? 'bg-green-900/40 text-green-400' : 'bg-red-900/40 text-red-400'}`}>
            {status.message}
          </p>
        )}
      </div>
    </Modal>
  )
}
