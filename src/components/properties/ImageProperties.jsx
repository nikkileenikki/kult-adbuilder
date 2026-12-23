import React, { useEffect, useRef, useState } from 'react'
import { Field, NumInput } from '../left/PropertiesSection.jsx'

const ACCEPT = 'image/jpeg,image/png,image/gif,image/svg+xml,image/webp'

// Reads an image file into a data URL plus its natural size.
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => {
      const src = reader.result
      const img = new Image()
      img.onload = () => resolve({ src, w: img.naturalWidth, h: img.naturalHeight })
      img.onerror = () => reject(new Error('Not a readable image'))
      img.src = src
    }
    reader.readAsDataURL(file)
  })
}

export default function ImageProperties({ el, save }) {
  const fileRef = useRef(null)
  const [natural, setNatural] = useState(null) // { w, h } of the current image
  const [dragOver, setDragOver] = useState(false)

  // The current image's own size, to offer fitting the layer to its proportions.
  useEffect(() => {
    if (!el.src) { setNatural(null); return }
    let live = true
    const img = new Image()
    img.onload = () => { if (live) setNatural({ w: img.naturalWidth, h: img.naturalHeight }) }
    img.src = el.src
    return () => { live = false }
  }, [el.src])

  // Swap the picture and keep the layer: its position, size, animations, clicks,
  // skinner settings and everything else stay as they are.
  const replace = async (file) => {
    if (!file || !file.type.startsWith('image/')) return
    try {
      const { src } = await readImage(file)
      save({ src, filename: file.name })
    } catch (_) { /* unreadable file: leave the layer as it is */ }
  }

  const ratioOff = natural && el.width && el.height
    && Math.abs(el.width / el.height - natural.w / natural.h) > 0.01
  const fitRatio = () => {
    if (!natural) return
    save({ height: Math.max(1, Math.round((el.width * natural.h) / natural.w)) })
  }

  return (
    <div className="space-y-2 pb-2 border-b border-gray-700">
      <Field label="Image">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); replace(e.dataTransfer.files?.[0]) }}
          className={`flex items-center gap-2 rounded border p-1.5 ${dragOver ? 'border-blue-500 bg-blue-500/10' : 'border-gray-700 bg-gray-800/60'}`}
        >
          {el.src && <img src={el.src} alt="" className="w-10 h-10 object-contain rounded bg-gray-900 shrink-0" />}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-gray-300 truncate" title={el.filename || ''}>{el.filename || 'Image'}</div>
            {natural && <div className="text-[10px] text-gray-500">{natural.w} × {natural.h}</div>}
          </div>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            title="Swap the picture, keeping this layer's position, size and animations (or drop an image here)"
            className="shrink-0 px-2 h-7 rounded border border-gray-700 bg-gray-800 hover:bg-gray-700 text-[11px] text-gray-200"
          >
            <i className="fa-solid fa-arrow-right-arrow-left mr-1" style={{ fontSize: 10 }} /> Replace
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            aria-label="Replace image"
            className="hidden"
            onChange={(e) => { replace(e.target.files?.[0]); e.target.value = '' }}
          />
        </div>
        {ratioOff && (
          <button
            type="button"
            onClick={fitRatio}
            title="Change the layer's height to match the image's proportions (width kept)"
            className="mt-1 text-[11px] text-pink-300 hover:text-pink-200"
          >
            <i className="fa-solid fa-expand mr-1" style={{ fontSize: 10 }} /> Fit to image ratio
          </button>
        )}
      </Field>
      <Field label="Border Radius">
        <NumInput value={el.borderRadius || 0} min={0} max={200} onChange={(v) => save({ borderRadius: v })} />
      </Field>
    </div>
  )
}
