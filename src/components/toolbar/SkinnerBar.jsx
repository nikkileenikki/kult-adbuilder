import React, { useState } from 'react'
import { useCanvasStore } from '../../store/canvasStore.js'
import { useUiStore } from '../../store/uiStore.js'
import { SKINNER_SURFACES, switchSurface, updateSkinner, copySurface, allSurfaces, sideFit, skinnerClickTagCount, MAX_CLICK_TAGS, COPY_SOURCES, surfaceDef } from '../../utils/skinner.js'
import { RUNTIME_JS_FILE, RUNTIME_CSS_FILE, downloadSkinnerRuntime } from '../../utils/exportSkinner.js'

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
  const current = SKINNER_SURFACES.find((d) => d.key === sk.surface)
  const fitMode = sideFit(sk)
  const autoCount = skinnerClickTagCount({ ...sk, clickTagCount: null }, surfaces)
  const clamp = (v) => Math.max(1, Math.min(MAX_CLICK_TAGS, Math.round(Number(v) || 1)))
  const fitSelect = (
    <select
      value={fitMode}
      onChange={(e) => updateSkinner({ sideFit: e.target.value })}
      aria-label="Side panel height"
      title="How the side panels handle the browser's height"
      className="bg-gray-800 border border-gray-700 rounded px-1.5 py-1 text-gray-200"
    >
      <option value="pin">Height: pin layers to top / middle / bottom</option>
      <option value="height">Height: scale the artwork to the screen height</option>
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
        {(COPY_SOURCES[sk.surface] || []).filter((k) => tabs.some((t) => t.key === k)).map((k) => (
          <button
            key={k}
            onClick={() => copyFrom(k)}
            className="ml-1 px-2 py-1 rounded bg-gray-800 border border-gray-700 text-gray-300 hover:bg-gray-700"
            title={`Replace this panel with a copy of the ${surfaceDef(k).label} panel, to start from the same design`}
          >
            <i className="fa-solid fa-copy mr-1" style={{ fontSize: 10 }} />
            Copy from {surfaceDef(k).label}
          </button>
        ))}
        {(sk.surface === 'left' || sk.surface === 'right') && <span className="ml-1">{fitSelect}</span>}
        <span className="text-gray-500 ml-1 truncate">{current?.w}×{current?.h} · {current?.hint}</span>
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
          <span className="text-gray-400">Click tags</span>
          <div className="flex items-center gap-2 flex-wrap">
            {tabs.map((d) => (
              <label key={d.key} className="flex items-center gap-1 text-gray-300">
                {d.label}
                <input
                  type="number" min={1} max={MAX_CLICK_TAGS}
                  value={sk.clickTags?.[d.key] ?? 1}
                  onChange={(e) => updateSkinner({ clickTags: { ...sk.clickTags, [d.key]: clamp(e.target.value) } })}
                  aria-label={`${d.label} click tag`}
                  className="bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 w-12 text-white"
                />
              </label>
            ))}
          </div>
          <span className="text-gray-400">Manifest click tags</span>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="number" min={1} max={MAX_CLICK_TAGS}
              value={sk.clickTagCount ?? ''}
              placeholder={String(autoCount)}
              onChange={(e) => updateSkinner({ clickTagCount: e.target.value === '' ? null : clamp(e.target.value) })}
              aria-label="Manifest click tag count"
              className="bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 w-14 text-white"
            />
            <span className="text-gray-500">
              Exported: {skinnerClickTagCount(sk, surfaces)}. Empty = the highest tag the panels and clickthrough layers use ({autoCount});
              set it higher for extra tags. Add clickthrough layers for more click areas on a panel.
            </span>
          </div>
          <span className="text-gray-400">Side panels</span>
          <div>{fitSelect}</div>
          <span className="text-gray-400">Page background</span>
          <div className="flex items-center gap-2">
            <input
              type="color"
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
              placeholder="Empty: use the copies in the ZIP"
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
            then enter the folder URL here and index.html will load them from there.
          </span>
        </div>
      )}
    </div>
  )
}
