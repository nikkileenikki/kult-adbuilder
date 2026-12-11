import React, { useState, useEffect } from 'react'
import { useCanvasStore } from '../../store/canvasStore.js'
import { useHistoryStore } from '../../store/historyStore.js'
import TextProperties from '../properties/TextProperties.jsx'
import ShapeProperties from '../properties/ShapeProperties.jsx'
import ImageProperties from '../properties/ImageProperties.jsx'
import VideoProperties from '../properties/VideoProperties.jsx'
import ClickthroughProperties from '../properties/ClickthroughProperties.jsx'
import InvisibleProperties from '../properties/InvisibleProperties.jsx'
import AlignPad from '../properties/AlignPad.jsx'
import { resolveAnchorX, resolveWidth, resolveHeight, resolveMaxSize, surfaceDef, PIN_OPTIONS, PIN_X_OPTIONS, SIZE_OPTIONS } from '../../utils/skinner.js'

export default function PropertiesSection() {
  const { elements, selectedId, updateElement, canvasHeight, canvasWidth, skinner } = useCanvasStore()
  const { saveState } = useHistoryStore()
  const el = elements.find((e) => e.id === selectedId)
  if (!el) return null

  const update = (patch) => updateElement(selectedId, patch)
  // Coalesce key = the element plus the fields being written, so a burst of edits to
  // one control (every keystroke in a text box, every step of a colour picker drag)
  // collapses into a single undo step instead of one per character. Moving to a
  // different field — or pausing — starts a fresh step. See historyStore.saveState.
  const save = (patch) => {
    saveState(`${selectedId}:${Object.keys(patch).join(',')}`)
    update(patch)
  }

  const isLocked = el.locked
  // Aspect-ratio lock applies to anything with a width and a height, not just images.
  // It used to additionally require `el.type === 'image'`, which broke the feature in
  // both directions: for a shape or text layer the lock button toggled the stored flag
  // but never lit up and never constrained the W/H fields (so it read as doing
  // nothing), while ResizeHandle — which has no such type check — *did* honour the
  // flag when dragging a corner. Worst affected were videos, where selecting a
  // transcoded asset sets lockAspectRatio itself (see VideoProperties): resizing was
  // silently ratio-locked with the UI showing it unlocked and no way to turn it off.
  const ratioLocked = !!el.lockAspectRatio && el.width > 0 && el.height > 0
  const currentRatio = el.width && el.height ? el.width / el.height : 1
  const ratio = ratioLocked ? currentRatio : null

  const saveWidth = (v) => {
    const w = Math.max(1, v)
    save(ratio ? { width: w, height: Math.round(w / ratio) } : { width: w })
  }
  const saveHeight = (v) => {
    const h = Math.max(1, v)
    save(ratio ? { height: h, width: Math.round(h * ratio) } : { height: h })
  }

  // Fill canvas height while preserving current aspect ratio
  const fillHeight = () => {
    const r = currentRatio
    save({ height: canvasHeight, width: Math.round(canvasHeight * r) })
  }

  return (
    <div className="mb-2.5 relative">
      <h2 className="text-sm font-semibold mb-1.5 text-white">Properties</h2>
      <div className={`space-y-2 bg-gray-900 rounded-lg p-2 ${isLocked ? 'opacity-60 pointer-events-none' : ''}`}>
        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 pb-2 border-b border-gray-700">
          {/* Width / Height with lock + fill-height */}
          <div className="col-span-2">
            <div className="flex items-end gap-1">
              <div className="flex-1">
                <label className="text-xs text-gray-400">Width</label>
                <NumInput value={el.width} onChange={saveWidth} />
              </div>
              <div className="flex flex-col gap-1 pb-0.5">
                <button
                  tabIndex={-1}
                  onClick={() => save({ lockAspectRatio: !el.lockAspectRatio })}
                  title={ratioLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                  className={`flex items-center justify-center rounded transition-colors ${ratioLocked ? 'text-blue-400' : 'text-gray-600 hover:text-gray-400'}`}
                  style={{ width: 20, height: 20 }}
                >
                  {/* Both arms used to be fa-link, leaving a faint colour change as the
                      only cue — a broken-link glyph makes the off state legible. */}
                  <i className={`fa-solid ${ratioLocked ? 'fa-link' : 'fa-link-slash'}`} style={{ fontSize: 10 }} />
                </button>
                {el.type === 'image' && (
                  <button
                    tabIndex={-1}
                    onClick={fillHeight}
                    title="Fill canvas height keeping ratio"
                    className="flex items-center justify-center rounded text-gray-600 hover:text-green-400 transition-colors"
                    style={{ width: 20, height: 20 }}
                  >
                    <i className="fa-solid fa-arrows-up-down" style={{ fontSize: 10 }} />
                  </button>
                )}
              </div>
              <div className="flex-1">
                <label className="text-xs text-gray-400">Height</label>
                <NumInput value={el.height} onChange={saveHeight} />
              </div>
            </div>
          </div>

          <Field label="X Position">
            <NumInput value={el.x} onChange={(v) => save({ x: v })} />
          </Field>
          <Field label="Y Position">
            <NumInput value={el.y} onChange={(v) => save({ y: v })} />
          </Field>
          <Field label="Rotation">
            <NumInput value={el.rotation} onChange={(v) => save({ rotation: v })} placeholder="degrees" />
          </Field>
          <Field label="Opacity">
            <input
              type="range" min={0} max={1} step={0.1} value={el.opacity}
              onChange={(e) => update({ opacity: parseFloat(e.target.value) })}
              className="w-full accent-blue-500 mt-1"
            />
            <div className="text-xs text-gray-500 text-right">{Math.round(el.opacity * 100)}%</div>
          </Field>
        </div>

        <AlignPad el={el} save={save} />

        {skinner && (() => {
          // Every panel scales its design to its width; each layer keeps to the panel's
          // top, middle or bottom, and is responsive, fixed or stretched in each
          // direction (see skinner.js resolveAnchor / resolveWidth / resolveHeight).
          const pin = PIN_OPTIONS.includes(el.skinAnchor) ? el.skinAnchor : 'auto'
          const wm = resolveWidth(el)
          const hm = resolveHeight(el, canvasHeight, { w: canvasWidth, elements })
          const btn = (active) => `min-w-0 h-7 px-0.5 flex items-center justify-center gap-1 rounded border text-[10px] font-semibold tracking-tight overflow-hidden ${active ? 'bg-pink-600/30 border-pink-500 text-pink-100' : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'}`
          // Side panels grow from 150 to 600px wide, so a responsive layer is capped at a
          // size on screen: by default its design width (the background excepted) and no
          // height limit (skinner.js resolveMaxSize). 0 = no limit; clearing the field
          // goes back to the default.
          const side = skinner.surface === 'left' || skinner.surface === 'right'
          const mx = resolveMaxSize(el, surfaceDef(skinner.surface), { w: canvasWidth, elements })
          const maxRow = (label, key, current) => {
            const isDefault = el[key] === undefined || el[key] === null || el[key] === ''
            return (
              <Field label={label}>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min={0} step={1}
                    value={current || (isDefault ? '' : 0)}
                    placeholder="No limit"
                    aria-label={label}
                    onChange={(e) => { const n = Math.round(Number(e.target.value)); save({ [key]: e.target.value === '' ? undefined : Math.max(0, n || 0) }) }}
                    className="w-20 bg-gray-800 rounded px-2 py-1 text-sm text-white border border-gray-700"
                  />
                  <span className="text-[11px] text-gray-500">px{isDefault && current ? ' (element width)' : ''}{!isDefault ? ' · clear for default' : ''} · 0 = no limit</span>
                </div>
              </Field>
            )
          }
          const sizeRow = (label, key, mode) => (
            <Field label={label}>
              <div className="grid grid-cols-[1.35fr_1fr_1fr] gap-1" role="group" aria-label={label}>
                {SIZE_OPTIONS.map((a) => (
                  <button key={a} type="button" aria-pressed={mode === a} title={SIZE_TITLES[a]} onClick={() => save({ [key]: a })} className={btn(mode === a)}>
                    {SIZE_LABELS[a]}
                  </button>
                ))}
              </div>
            </Field>
          )
          return (
            <>
              <Field label="Pin vertically">
                <div className="grid grid-cols-4 gap-1" role="group" aria-label="Pin vertically">
                  {PIN_OPTIONS.map((a) => {
                    const name = a[0].toUpperCase() + a.slice(1)
                    return (
                      <button key={a} type="button" aria-pressed={pin === a} aria-label={name} title={PIN_TITLES[a]} onClick={() => save({ skinAnchor: a })} className={btn(pin === a)}>
                        {a === 'auto' ? 'Auto' : <i className={`fa-solid ${PIN_ICONS[a]}`} style={{ fontSize: 12 }} />}
                      </button>
                    )
                  })}
                </div>
              </Field>
              {wm === 'fixed' && (
                // A fixed-width layer keeps its distance from one side of the panel and
                // is cropped from the other(s) when the panel is narrower.
                <Field label="Pin horizontally">
                  <div className="grid grid-cols-4 gap-1" role="group" aria-label="Pin horizontally">
                    {PIN_X_OPTIONS.map((a) => {
                      const on = (PIN_X_OPTIONS.includes(el.skinAnchorX) ? el.skinAnchorX : 'auto') === a
                      return (
                        <button key={a} type="button" aria-pressed={on} aria-label={PIN_X_NAMES[a]} title={PIN_X_TITLES[a]} onClick={() => save({ skinAnchorX: a })} className={btn(on)}>
                          {a === 'auto' ? 'Auto' : <i className={`fa-solid ${PIN_X_ICONS[a]}`} style={{ fontSize: 12 }} />}
                        </button>
                      )
                    })}
                  </div>
                </Field>
              )}
              {sizeRow('Width', 'skinStretchX', wm)}
              {side && wm === 'responsive' && maxRow('Max width', 'skinMaxW', mx.mw)}
              {sizeRow('Height', 'skinHeight', hm)}
              {side && hm === 'responsive' && maxRow('Max height', 'skinMaxH', mx.mh)}
              <p className="text-[11px] text-gray-500 -mt-1" data-size-hint>
                {SIZE_HINT(wm, hm, resolveAnchorX(el, surfaceDef(skinner.surface)), !el.skinHeight && hm === 'stretch' && el.skinAnchor !== 'stretch')}
              </p>
            </>
          )
        })()}

        {el.type === 'text' && <TextProperties el={el} update={update} save={save} />}
        {el.type === 'shape' && <ShapeProperties el={el} update={update} save={save} />}
        {el.type === 'image' && <ImageProperties el={el} update={update} save={save} />}
        {el.type === 'video' && <VideoProperties el={el} update={update} save={save} elements={elements} />}
        {el.type === 'clickthrough' && <ClickthroughProperties el={el} update={update} save={save} />}
        {el.type === 'invisible' && <InvisibleProperties el={el} update={update} save={save} elements={elements} />}
      </div>

      {isLocked && (
        <div className="absolute inset-0 flex items-center justify-center rounded-lg" style={{ background: 'rgba(17,24,39,0.62)', backdropFilter: 'blur(1px)' }}>
          <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-800 border border-gray-600 text-sm font-semibold text-gray-200 shadow-lg">
            <i className="fa-solid fa-lock" /> Locked layer
          </div>
        </div>
      )}
    </div>
  )
}

export function Field({ label, children }) {
  return (
    <div>
      <label className="text-xs text-gray-400">{label}</label>
      {children}
    </div>
  )
}

export function NumInput({ value, onChange, min, max, placeholder }) {
  const [local, setLocal] = useState(String(value ?? ''))

  useEffect(() => { setLocal(String(value ?? '')) }, [value])

  return (
    <input
      type="number" value={local} min={min} max={max} placeholder={placeholder}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={() => {
        const n = parseFloat(local)
        if (!isNaN(n)) onChange(n)
        else setLocal(String(value ?? ''))
      }}
      className="w-full bg-gray-800 rounded px-2 py-1 text-sm text-gray-100"
    />
  )
}

export function TextInput({ value, onChange, placeholder }) {
  return (
    <input
      type="text" value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-gray-800 rounded px-2 py-1 text-sm text-gray-100"
    />
  )
}

export function SelectInput({ value, onChange, children }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-gray-800 rounded px-2 py-1 text-sm text-gray-100"
    >
      {children}
    </select>
  )
}

const SIZE_LABELS = { responsive: 'Responsive', fixed: 'Fixed', stretch: 'Stretch' }
const SIZE_TITLES = {
  responsive: 'Responsive — scales with the panel',
  fixed: 'Fixed — keeps its design size; cropped instead of shrinking on narrower screens',
  stretch: 'Stretch — stretches with the panel, keeping its share of it',
}
const PIN_X_NAMES = { auto: 'Auto', left: 'Left', center: 'Centre', right: 'Right' }
const PIN_X_ICONS = { left: 'fa-arrow-left-long', center: 'fa-arrows-left-right-to-line', right: 'fa-arrow-right-long' }
const PIN_X_TITLES = {
  auto: 'Auto — centred on top/bottom panels, against the page edge on side panels',
  left: 'Left — keeps its distance from the panel\'s left edge; cropped from the right',
  center: 'Centre — stays centred; cropped from both sides',
  right: 'Right — keeps its distance from the panel\'s right edge; cropped from the left',
}
const CROP_HINT = {
  left: ' It keeps to the panel\'s left; cropped from the right when the panel is narrower.',
  center: ' It stays centred, cropped left and right when the panel is narrower.',
  right: ' It keeps to the panel\'s right; cropped from the left when the panel is narrower.',
}
function SIZE_HINT(wm, hm, hx, autoBg) {
  const say = (dim, m) => (m === 'responsive' ? `${dim} scales with the panel` : m === 'fixed' ? `${dim} keeps its design size` : `${dim} stretches with the panel`)
  const crop = wm === 'fixed' ? CROP_HINT[hx] : ''
  return `${say('Width', wm)}; ${say('height', hm)}${autoBg ? ' (the full-size bottom layer is the background)' : ''}.${crop}`
}
const PIN_ICONS = { top: 'fa-arrows-up-to-line', middle: 'fa-grip-lines', bottom: 'fa-arrows-down-to-line' }
const PIN_TITLES = {
  auto: 'Auto — picked from where the layer sits',
  top: 'Top — keeps its distance from the panel top',
  middle: 'Middle — stays centred on the panel',
  bottom: 'Bottom — keeps its distance from the panel bottom',
}

