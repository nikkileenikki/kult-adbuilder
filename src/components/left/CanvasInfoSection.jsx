import React from 'react'
import { useCanvasStore } from '../../store/canvasStore.js'
import { surfaceDef } from '../../utils/skinner.js'

// Shown in the left panel while nothing is selected: the canvas being edited — its size,
// or for a skinner the panel and its design size — plus its layer count.
export default function CanvasInfoSection() {
  const { canvasWidth, canvasHeight, elements, skinner } = useCanvasStore()
  const panel = skinner ? surfaceDef(skinner.surface) : null
  const layers = elements.length
  return (
    <div className="mt-3 pt-3 border-t border-gray-700" data-canvas-info>
      <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2 flex items-center gap-1.5">
        <i className="fa-solid fa-vector-square" style={{ fontSize: 11 }} /> Canvas
      </h2>
      <div className="bg-gray-900 rounded p-2.5 space-y-1.5 text-xs">
        {panel && (
          <div className="flex justify-between gap-2">
            <span className="text-gray-400">Skinner panel</span>
            <span className="text-pink-200 font-medium truncate">{panel.label}</span>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <span className="text-gray-400">Size</span>
          <span className="text-white font-semibold tabular-nums">{canvasWidth} × {canvasHeight} px</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-gray-400">Layers</span>
          <span className="text-gray-200 tabular-nums">{layers}</span>
        </div>
      </div>
      <p className="text-[11px] text-gray-500 mt-1.5">Select a layer to edit its properties.</p>
    </div>
  )
}
