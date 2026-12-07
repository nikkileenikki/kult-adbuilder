import React, { useState, useMemo, useRef, useLayoutEffect } from 'react'
import { useCanvasStore } from '../../store/canvasStore.js'
import { buildSkinnerPreviewHtml } from '../../utils/exportSkinner.js'
import useEscapeKey from '../../hooks/useEscapeKey.js'

// A skinner depends on the browser size (side panels shrink, disappear below ~1580px
// wide, the iPad top takes over at 1024px), so it's previewed at real screen sizes,
// scaled down to fit, around a stand-in for the publisher's page.
const VIEWPORTS = [
  // The preview at 1:1, as wide as the preview area: resize the browser window and the
  // skinner responds exactly as on a real page. The fixed sizes below are drawn at that
  // size and then scaled down to fit, which shrinks everything evenly — not what the ad
  // does — so this (or "Open in new tab") is the way to judge crop and scaling.
  { fluid: true, label: 'Fit window (actual size)' },
  { w: 1366, h: 768, label: 'Laptop 1366×768' },
  { w: 1440, h: 900, label: 'Laptop 1440×900' },
  { w: 1680, h: 1050, label: '1680×1050' },
  { w: 1920, h: 1080, label: 'Desktop 1920×1080' },
  { w: 2560, h: 1440, label: 'Large 2560×1440' },
  // iPads: at 1024px and under the iPad panels take over (narrower than their design
  // in portrait, so that's where "crop left and right" shows); wider iPads in landscape
  // get the desktop panels.
  { w: 1180, h: 820, label: 'iPad Air landscape 1180×820' },
  { w: 1024, h: 768, label: 'iPad landscape 1024×768' },
  { w: 820, h: 1180, label: 'iPad Air portrait 820×1180' },
  { w: 768, h: 1024, label: 'iPad portrait 768×1024' },
]

export default function SkinnerPreviewModal({ onClose, bannerName }) {
  useEscapeKey(onClose)
  const state = useCanvasStore()
  const [vp, setVp] = useState(VIEWPORTS[4])
  const [nonce, setNonce] = useState(0)
  const html = useMemo(() => buildSkinnerPreviewHtml(state, { bannerName }), // eslint-disable-line react-hooks/exhaustive-deps
    [state.skinner, state.elements, state.groups, state.animDuration, state.animLoop, nonce])
  const boxRef = useRef(null)
  const [scale, setScale] = useState(0.5)
  const [boxSize, setBoxSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const fit = () => {
      setBoxSize({ w: el.clientWidth, h: el.clientHeight })
      setScale(vp.fluid ? 1 : Math.min(1, (el.clientWidth - 16) / vp.w, (el.clientHeight - 16) / vp.h))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [vp])

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-gray-900 border border-gray-700 rounded-xl shadow-2xl flex flex-col" style={{ width: '92vw', height: '90vh' }}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-700 shrink-0 gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <i className="fa-solid fa-eye text-pink-400" style={{ fontSize: 14 }} />
            <h2 className="text-sm font-semibold text-white">Skinner preview</h2>
            <span className="text-xs text-gray-500 truncate" data-preview-scale>
              actual export output · {vp.fluid ? `${boxSize.w}×${boxSize.h} at 100% — resize the window to test` : `${vp.w}×${vp.h} shown at ${Math.round(scale * 100)}%`}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            {VIEWPORTS.map((v) => (
              <button
                key={v.label}
                title={v.fluid ? 'Show the skinner at 100%, as wide as this window — resize the window to see it respond' : `Drawn at ${v.w}×${v.h}, scaled down to fit`}
                onClick={() => setVp(v)}
                aria-pressed={vp === v}
                className={`px-2 py-1 rounded text-xs border ${vp === v ? 'bg-pink-600/30 border-pink-500 text-pink-100' : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'}`}
              >
                {v.label}
              </button>
            ))}
            <button
              onClick={() => { const url = URL.createObjectURL(new Blob([html], { type: 'text/html' })); window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60000) }}
              title="Open the preview as a full page you can resize"
              className="px-2 py-1 rounded text-xs border bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700"
            >
              <i className="fa-solid fa-up-right-from-square mr-1" style={{ fontSize: 10 }} /> Open in new tab
            </button>
            <button onClick={() => setNonce((n) => n + 1)} title="Replay" className="text-gray-400 hover:text-white px-2 py-1 text-xs">
              <i className="fa-solid fa-rotate-right" style={{ fontSize: 11 }} />
            </button>
            <button onClick={onClose} className="text-gray-400 hover:text-white ml-1">
              <i className="fa-solid fa-xmark" style={{ fontSize: 16 }} />
            </button>
          </div>
        </div>
        <div ref={boxRef} className="flex-1 overflow-hidden flex items-center justify-center bg-gray-950 min-h-0 relative">
          {vp.fluid ? (
            <iframe
              key={`fluid-${nonce}`}
              title="Skinner preview"
              srcDoc={html}
              sandbox="allow-scripts allow-same-origin"
              className="absolute inset-0 w-full h-full"
              style={{ border: 'none', background: '#fff' }}
            />
          ) : (
          <div style={{ width: vp.w * scale, height: vp.h * scale }} className="relative shadow-2xl">
            <iframe
              key={`${vp.w}x${vp.h}-${nonce}`}
              title="Skinner preview"
              srcDoc={html}
              sandbox="allow-scripts allow-same-origin"
              style={{ width: vp.w, height: vp.h, border: 'none', transform: `scale(${scale})`, transformOrigin: '0 0', background: '#fff', position: 'absolute', left: 0, top: 0 }}
            />
          </div>
          )}
        </div>
      </div>
    </div>
  )
}
