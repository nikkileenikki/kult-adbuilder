import React from 'react'
import ColorInput from './ColorInput.jsx'

// Palette swatch that opens the colour picker (ColorInput's, HEX first) for a custom
// colour next to the brand palette.
export default function CustomColorButton({ value, onChange, size = 24, title = 'Custom color' }) {
  return (
    <ColorInput value={value || '#000000'} onChange={(e) => onChange(e.target.value)} title={title} aria-label={title}
      style={{ width: size, height: size, padding: 0, flexShrink: 0 }} className="rounded">
      <span
        aria-hidden="true"
        style={{
          width: size, height: size, borderRadius: 4, border: '2px solid #444', boxSizing: 'border-box',
          background: '#374151', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        <i className="fa-solid fa-palette" style={{ fontSize: Math.round(size * 0.46), color: '#d1d5db' }} />
      </span>
    </ColorInput>
  )
}
