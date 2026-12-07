import React, { useState } from 'react'
import { useCanvasStore } from '../../store/canvasStore.js'
import { useUiStore } from '../../store/uiStore.js'
import { SKINNER_SURFACES, switchSurface, updateSkinner, copySurface, allSurfaces, sideFit, bandFit, surfaceDef } from '../../utils/skinner.js'
import { RUNTIME_JS_FILE, RUNTIME_CSS_FILE, downloadSkinnerRuntime } from '../../utils/exportSkinner.js'
import ColorInput from '../common/ColorInput.jsx'

// Shown under the toolbar while editing a skinner: one tab per panel (the canvas edits
// the selected one), plus the skinner's own settings.
export default function SkinnerBar() {
  const state = useCanvasStore()
  const sk = state.skinner
  const { setCanvasZoom } = useUiStore()
  const [showSettings, setShowSettings] = useState(false)
  if (!sk) return null
  const surfaces = allSurfaces(state)
  const tabs = SKINNER_SURFACES.filter((d) => !d.optional || sk.hasBottom)
  const fitMode = sideFit(sk)
  const fitSelect = (
    <select
      value={fitMode}
      onChange={(e) => updateSkinner({ sideFit: e.target.value })}
      aria-label="Side panel height"
      title="How the side panels fit the space beside the page"
      className="bg-gray-800 border border-gray-700 rounded px-1.5 py-1 text-gray-200"
    >
      <option value="pin">Side: scale to the panel width (pin layers)</option>
      <option value="crop">Side: fixed size, crop the outer edge (pin layers)</option>
      <option value="height">Side: scale the artwork to the screen height</option>
    </select>
  )

  const bandSelect = (
    <select
      value={bandFit(sk)}
      onChange={(e) => updateSkinner({ bandFit: e.target.value })}
      aria-label="Top and bottom panel width"
      title="How the top and bottom panels handle a browser narrower than their design"
      className="bg-gray-800 border border-gray-700 rounded px-1.5 py-1 text-gray-200"
    >
      <option value="scale">Width: scale the artwork to the panel</option>
      <option value="crop">Width: fixed size, crop left and right</option>
    </select>
  )

  const fit = (w, h) => {
    const vp = document.getElementById('canvas-viewport')
    if (!vp) return
    const scale = Math.min((vp.clientWidth - 80) / w, (vp.clientHeight - 80) / h)
    setCanvasZoom(Math.max(25, Math.min(200, Math.round(scale * 100 / 5) * 5)))
  }
  const go = (d) => {
    switchSurface(d.key)
    requestAnimationFrame(() => fit(d.w, d.h))
  }
  const toggleBottom = (on) => {
    if (!on && surfaceDef(sk.surface)?.optional) go(SKINNER_SURFACES[0])
    updateSkinner({ hasBottom: on })
  }
  const copyFrom = (from) => {
    const n = surfaces[from]?.elements?.length || 0
    const here = surfaces[sk.surface]?.elements?.length || 0
    const label = surfaceDef(from)?.label || from
    if (!n) { alert(`The ${label} panel has no layers to copy.`); return }
    if (here && !confirm(`Replace the ${here} layer(s) on this panel with a copy of the ${label} panel?`)) return
    copySurface(from, sk.surface)
  }

  return (
    <div className="bg-gray-900 border-b border-gray-700 px-3 py-1.5 shrink-0 text-xs" data-skinner-bar>
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-pink-300 font-semibold flex items-center gap-1.5 mr-1">
          <i className="fa-solid fa-table-cells-large" style={{ fontSize: 11 }} /> Skinner
        </span>
        {tabs.map((d) => {
          const count = surfaces[d.key]?.elements?.length || 0
          const active = sk.surface === d.key
          return (
            <button
              key={d.key}
              onClick={() => go(d)}
              title={d.hint}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded border ${active ? 'bg-pink-600/30 border-pink-500 text-pink-100' : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'}`}
            >
              {d.label}
              <span className={`ml-1.5 tabular-nums ${active ? 'text-pink-200' : 'text-gray-500'}`}>{count}</span>
            </button>
          )
        })}
        <label className="flex items-center gap-1.5 ml-1 text-gray-300 cursor-pointer" title="Add bottom banners (desktop and iPad) at the end of the page">
          <input type="checkbox" checked={!!sk.hasBottom} onChange={(e) => toggleBottom(e.target.checked)} className="w-3.5 h-3.5" />
          Bottom panels
        </label>
        {/* Any panel can start from a copy of any other panel in the skinner. */}
        <select
          value=""
          onChange={(e) => { const k = e.target.value; e.target.value = ''; if (k) copyFrom(k) }}
          aria-label="Copy from panel"
          title="Replace this panel with a copy of another panel, to start from the same design"
          className="ml-1 bg-gray-800 border border-gray-700 rounded px-1.5 py-1 text-gray-200"
        >
          <option value="">Copy from…</option>
          {tabs.filter((t) => t.key !== sk.surface).map((t) => (
            <option key={t.key} value={t.key}>
              {t.label} ({surfaces[t.key]?.elements?.length || 0} layer{(surfaces[t.key]?.elements?.length || 0) === 1 ? '' : 's'})
            </option>
          ))}
        </select>
        {(sk.surface === 'left' || sk.surface === 'right') ? <span className="ml-1">{fitSelect}</span> : <span className="ml-1">{bandSelect}</span>}
        <button
          onClick={() => setShowSettings((v) => !v)}
          aria-expanded={showSettings}
          className="ml-auto px-2 py-1 rounded bg-gray-800 border border-gray-700 text-gray-300 hover:bg-gray-700"
        >
          <i className="fa-solid fa-sliders mr-1" style={{ fontSize: 10 }} /> Skinner settings
        </button>
      </div>

      {showSettings && (
        <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center max-w-3xl" data-skinner-settings>
          <span className="text-gray-400">Clicks</span>
          <span className="text-gray-500">
            Add Clickthrough layers to the panels (pin them with Stretch to cover a whole panel). The manifest's click tag count
            follows the highest Click Index used.
          </span>
          <span className="text-gray-400">Top &amp; bottom panels</span>
          <div>{bandSelect}</div>
          <span className="text-gray-400">Side panels</span>
          <div>{fitSelect}</div>
          <span className="text-gray-400">Page background</span>
          <div className="flex items-center gap-2">
            <ColorInput
              value={/^#[0-9a-f]{6}$/i.test(sk.pageBackground || '') ? sk.pageBackground : '#000000'}
              onChange={(e) => updateSkinner({ pageBackground: e.target.value })}
              className="w-7 h-6 bg-transparent border border-gray-700 rounded"
              aria-label="Page background colour"
            />
            <span className="text-gray-500">{sk.pageBackground || 'None (transparent)'}</span>
            {sk.pageBackground && (
              <button onClick={() => updateSkinner({ pageBackground: '' })} className="text-gray-400 hover:text-white">Clear</button>
            )}
          </div>
          <span className="text-gray-400">Runtime CDN URL</span>
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={sk.cdnBase || ''}
              onChange={(e) => updateSkinner({ cdnBase: e.target.value.trim() })}
              placeholder="Empty: built into index.html"
              className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-white w-80"
              aria-label="Runtime CDN URL"
            />
            <button onClick={downloadSkinnerRuntime} className="text-pink-300 hover:text-pink-200 whitespace-nowrap">
              <i className="fa-solid fa-download mr-1" style={{ fontSize: 10 }} /> Download runtime files
            </button>
          </div>
          <span />
          <span className="text-gray-500">
            The ZIP always includes <code>{RUNTIME_JS_FILE}</code> and <code>{RUNTIME_CSS_FILE}</code>. Upload them to your CDN,
            then enter the folder URL here and index.html will load them from there (falling back to the ZIP's copies if the CDN
            doesn't have them). Left empty, the runtime is built into index.html.
          </span>
        </div>
      )}
    </div>
  )
}
