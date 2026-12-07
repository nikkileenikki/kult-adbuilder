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
import { resolveAnchor, resolveStretchX, surfacePins, surfaceWidthVaries, surfaceScalesToWidth, PIN_OPTIONS, STRETCH_X_OPTIONS } from '../../utils/skinner.js'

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

        {skinner && surfacePins(skinner, skinner.surface) && (
          // A panel's height (in design px) changes with the browser, so a layer is
          // pinned to its top, middle or bottom, or stretched to its height, rather than
          // kept at its exact y (see skinner.js resolveAnchor and exportSkinner.js).
          <Field label="Pin to panel (height)">
            {/* Five labelled buttons overflowed the 224px panel; icons in an even grid
                fit, with the name in the tooltip and in the hint below. */}
            <div className="grid grid-cols-5 gap-1" role="group" aria-label="Pin to panel">
              {PIN_OPTIONS.map((a) => {
                const active = (el.skinAnchor || 'auto') === a
                const name = a[0].toUpperCase() + a.slice(1)
                return (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={active}
                    aria-label={name}
                    title={PIN_TITLES[a]}
                    onClick={() => save({ skinAnchor: a })}
                    className={`min-w-0 h-7 flex items-center justify-center rounded border ${active ? 'bg-pink-600/30 border-pink-500 text-pink-100' : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'}`}
                  >
                    {a === 'auto'
                      ? <span className="text-[10px] font-semibold">Auto</span>
                      : <i className={`fa-solid ${PIN_ICONS[a]}`} style={{ fontSize: 12 }} />}
                  </button>
                )
              })}
            </div>
            <p className="text-[11px] text-gray-500 mt-1">
              <PinHint el={el} pinned={resolveAnchor(el, canvasHeight, { w: canvasWidth, elements })} />
            </p>
          </Field>
        )}

        {skinner && (() => {
          // Horizontal stretch: fills the panel's width, keeping the left/right margins.
          // Only side panels following the screen height change width (the rest scale
          // to it), so elsewhere it is set ahead of time and the hint says so.
          const choice = el.skinStretchX || 'auto'
          const on = resolveStretchX(el, canvasHeight, { w: canvasWidth, elements })
          const live = surfaceWidthVaries(skinner, skinner.surface)
          return (
            <Field label="Stretch width">
              <div className="grid grid-cols-3 gap-1" role="group" aria-label="Stretch width">
                {STRETCH_X_OPTIONS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={choice === a}
                    title={STRETCH_X_TITLES[a]}
                    onClick={() => save({ skinStretchX: a === 'auto' ? undefined : a })}
                    className={`min-w-0 h-7 flex items-center justify-center gap-1 rounded border text-[10px] font-semibold ${choice === a ? 'bg-pink-600/30 border-pink-500 text-pink-100' : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'}`}
                  >
                    {a === 'stretch' && <i className="fa-solid fa-arrows-left-right" style={{ fontSize: 11 }} />}
                    {STRETCH_X_LABELS[a]}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                {choice === 'auto' ? `Auto: ${on ? 'stretch (the full-size bottom layer is the background)' : 'off'}. ` : ''}
                {on ? 'Fills the panel\'s width, keeping its left and right margins.' : 'Keeps its own width.'}
                {!live && ' Only side panels with a fixed size or following the screen height change width.'}
              </p>
              {surfaceScalesToWidth(skinner, skinner.surface) && (
                // The panel scales its whole design to its width, so layers shrink on a
                // narrower screen whatever this setting says. Say where that's changed.
                <p className="text-[11px] text-amber-300/90 mt-1" data-scales-note>
                  This panel scales its artwork to the panel's width, so it shrinks on narrower screens. To keep its size and
                  crop instead, choose <b>{skinner.surface === 'left' || skinner.surface === 'right' ? 'Side: fixed size, crop the outer edge' : 'Width: fixed size, crop left and right'}</b> in
                  the skinner bar above.
                </p>
              )}
            </Field>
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

const STRETCH_X_LABELS = { auto: 'Auto', fixed: 'Off', stretch: 'Stretch' }
const STRETCH_X_TITLES = {
  auto: 'Auto — the background stretches, other layers keep their width',
  fixed: 'Off — keeps its own width',
  stretch: 'Stretch — fills the panel width (backgrounds)',
}
const PIN_ICONS = { top: 'fa-arrows-up-to-line', middle: 'fa-grip-lines', bottom: 'fa-arrows-down-to-line', stretch: 'fa-arrows-up-down' }
const PIN_TITLES = {
  auto: 'Auto — picked from where the layer sits',
  top: 'Top — keeps its distance from the panel top',
  middle: 'Middle — stays centred on the panel',
  bottom: 'Bottom — keeps its distance from the panel bottom',
  stretch: 'Stretch — fills the panel height (backgrounds)',
}

function PinHint({ el, pinned }) {
  const auto = (el.skinAnchor || 'auto') === 'auto'
  return (
    <>
      {!auto ? `${pinned[0].toUpperCase() + pinned.slice(1)}. ` : ''}
      {auto ? `Auto: ${pinned}${pinned === 'stretch' ? ' (the full-size bottom layer is the background)' : ', from where it sits'}. ` : ''}
      {pinned === 'stretch'
        ? 'Fills the panel\'s height, keeping its top and bottom margins.'
        : `Keeps its distance from the panel's ${pinned} as the panel's height changes.`}
    </>
  )
}
