import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'

// Drop-in replacement for <input type="color">, with our own picker: HEX first.
//
// The native picker can't be told which format to open in (Chrome's always starts on
// RGB), and HEX is what people copy from brand guides. Same props as the input it
// replaces — value, onChange(e) with e.target.value, className, disabled, aria-label,
// title — so call sites only change the tag. onChange fires while dragging, like the
// native input's (the editor's save() coalesces a drag into one undo step).

const clamp = (n, a, b) => Math.min(b, Math.max(a, n))

export function normalizeHex(v) {
  let s = String(v || '').trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.split('').map((c) => c + c).join('')
  return /^[0-9a-f]{6}$/i.test(s) ? `#${s.toLowerCase()}` : null
}
const hexToRgb = (hex) => {
  const h = normalizeHex(hex) || '#000000'
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
}
const rgbToHex = (r, g, b) => '#' + [r, g, b].map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')).join('')
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return [h, max ? d / max : 0, max]
}
function hsvToRgb(h, s, v) {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255]
}

// Pointer drag over an element, reporting the position as 0..1 fractions.
function useDrag(onMove) {
  return useCallback((e) => {
    const el = e.currentTarget
    const report = (ev) => {
      const r = el.getBoundingClientRect()
      onMove(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1))
    }
    report(e)
    const up = () => { window.removeEventListener('pointermove', report); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', report)
    window.addEventListener('pointerup', up)
    e.preventDefault()
  }, [onMove])
}

export default function ColorInput({ value, onChange, className = '', style, disabled, title, 'aria-label': ariaLabel, children }) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef(null)
  const hex = normalizeHex(value) || '#000000'
  const emit = (v) => onChange?.({ target: { value: v } })
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        title={title || hex}
        aria-label={ariaLabel || 'Colour'}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-color-input
        onClick={() => setOpen((o) => !o)}
        className={`relative overflow-hidden disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${className}`}
        style={{ padding: 3, ...style }}
      >
        {children || <span className="block w-full h-full rounded-sm" style={{ background: hex, minHeight: 8, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.15)' }} />}
      </button>
      {open && <ColorPopover anchor={btnRef.current} hex={hex} onChange={emit} onClose={() => setOpen(false)} />}
    </>
  )
}

function ColorPopover({ anchor, hex, onChange, onClose }) {
  const ref = useRef(null)
  // HSV is kept locally so hue survives dragging into black/grey (where hex loses it).
  const [hsv, setHsv] = useState(() => rgbToHsv(...hexToRgb(hex)))
  const [hexText, setHexText] = useState(hex.slice(1).toUpperCase())
  const lastSent = useRef(hex)
  useEffect(() => {
    if (hex !== lastSent.current) { lastSent.current = hex; setHsv(rgbToHsv(...hexToRgb(hex))); setHexText(hex.slice(1).toUpperCase()) }
  }, [hex])

  const send = (h, s, v) => {
    setHsv([h, s, v])
    const out = rgbToHex(...hsvToRgb(h, s, v))
    lastSent.current = out
    setHexText(out.slice(1).toUpperCase())
    onChange(out)
  }
  const sendHex = (out) => {
    lastSent.current = out
    setHsv(rgbToHsv(...hexToRgb(out)))
    setHexText(out.slice(1).toUpperCase())
    onChange(out)
  }

  // Position under (or above) the swatch, kept inside the window.
  const [pos, setPos] = useState({ left: -9999, top: -9999 })
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return
    const a = anchor.getBoundingClientRect(), p = ref.current.getBoundingClientRect()
    let top = a.bottom + 6
    if (top + p.height > window.innerHeight - 8) top = Math.max(8, a.top - p.height - 6)
    const left = clamp(a.left, 8, window.innerWidth - p.width - 8)
    setPos({ left, top })
  }, [anchor])

  useEffect(() => {
    const down = (e) => { if (!ref.current?.contains(e.target) && !anchor?.contains(e.target)) onClose() }
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true) }
  }, [anchor, onClose])

  const [h, s, v] = hsv
  const dragSV = useDrag(useCallback((x, y) => send(hsv[0], x, 1 - y), [hsv])) // eslint-disable-line react-hooks/exhaustive-deps
  const dragHue = useDrag(useCallback((x) => send(x * 360, hsv[1], hsv[2]), [hsv])) // eslint-disable-line react-hooks/exhaustive-deps
  const rgb = hexToRgb(lastSent.current)
  const canPick = typeof window !== 'undefined' && 'EyeDropper' in window

  const commitHex = (text) => {
    const n = normalizeHex(text)
    if (n) sendHex(n)
    else setHexText(lastSent.current.slice(1).toUpperCase())
  }

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label="Colour picker"
      data-color-popover
      className="fixed z-[10000] w-56 bg-gray-800 border border-gray-600 rounded-lg shadow-2xl p-2.5 space-y-2 text-xs text-gray-200"
      style={pos}
    >
      {/* HEX first */}
      <div className="flex items-center gap-1.5">
        <span className="w-7 h-7 rounded border border-gray-600 shrink-0" style={{ background: lastSent.current }} />
        <label className="flex items-center flex-1 bg-gray-900 border border-gray-600 rounded px-1.5 focus-within:border-blue-500">
          <span className="text-gray-500 font-mono">#</span>
          <input
            value={hexText}
            onChange={(e) => {
              const t = e.target.value.replace(/[^0-9a-f#]/gi, '').replace(/^#/, '').slice(0, 6)
              setHexText(t.toUpperCase())
              if (t.length === 6) commitHex(t)
            }}
            onBlur={(e) => commitHex(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitHex(e.currentTarget.value) }}
            onPaste={(e) => { const t = e.clipboardData.getData('text'); if (normalizeHex(t)) { e.preventDefault(); commitHex(t) } }}
            aria-label="HEX"
            spellCheck={false}
            className="w-full bg-transparent py-1 font-mono uppercase text-white focus:outline-none"
            autoFocus
          />
        </label>
        {canPick && (
          <button
            type="button"
            title="Pick a colour from the screen"
            onClick={async () => { try { const r = await new window.EyeDropper().open(); const n = normalizeHex(r.sRGBHex); if (n) sendHex(n) } catch { /* cancelled */ } }}
            className="w-7 h-7 flex items-center justify-center rounded bg-gray-700 hover:bg-gray-600 text-gray-300 shrink-0"
          >
            <i className="fa-solid fa-eye-dropper" style={{ fontSize: 11 }} />
          </button>
        )}
      </div>

      {/* Saturation / brightness */}
      <div
        onPointerDown={dragSV}
        className="relative w-full h-32 rounded cursor-crosshair touch-none"
        style={{ background: `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${h},100%,50%))` }}
      >
        <span
          className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full border-2 border-white pointer-events-none"
          style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, boxShadow: '0 0 0 1px rgba(0,0,0,0.5)' }}
        />
      </div>

      {/* Hue */}
      <div
        onPointerDown={dragHue}
        className="relative w-full h-3 rounded cursor-pointer touch-none"
        style={{ background: 'linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' }}
      >
        <span
          className="absolute top-1/2 w-3 h-3 -ml-1.5 -mt-1.5 rounded-full border-2 border-white pointer-events-none"
          style={{ left: `${(h / 360) * 100}%`, boxShadow: '0 0 0 1px rgba(0,0,0,0.5)' }}
        />
      </div>

      {/* RGB, second */}
      <div className="grid grid-cols-3 gap-1">
        {['R', 'G', 'B'].map((c, i) => (
          <label key={c} className="flex items-center gap-1 bg-gray-900 border border-gray-700 rounded px-1">
            <span className="text-gray-500">{c}</span>
            <input
              type="number" min={0} max={255}
              value={rgb[i]}
              onChange={(e) => { const n = [...rgb]; n[i] = clamp(Number(e.target.value) || 0, 0, 255); sendHex(rgbToHex(...n)) }}
              aria-label={c}
              className="w-full bg-transparent py-0.5 text-white focus:outline-none tabular-nums"
            />
          </label>
        ))}
      </div>
    </div>,
    document.body,
  )
}
