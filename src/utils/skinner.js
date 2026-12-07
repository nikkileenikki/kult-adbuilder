// Skinner format: a frame of panels around the publisher's page (top, left, right and
// an optional bottom, plus an iPad version of the top), instead of one fixed-size banner.
//
// Each panel is a "surface", edited on the normal canvas one at a time: the canvas
// holds the active surface's layers in canvasStore.elements/groups, and the others
// wait in canvasStore.skinner.surfaces until switched to. Everything the editor does
// for a banner (images, text, shapes, animations, timeline) therefore works per panel
// unchanged. exportSkinner.js compiles all surfaces into one skinner.

import { useCanvasStore } from '../store/canvasStore.js'
import { useHistoryStore } from '../store/historyStore.js'

// Design sizes. Bands are 250px tall and scale with the panel's width (top/bottom
// are at most 1280 wide: the publisher's content width). Side panels have no fixed
// size — they are whatever is left beside the 1280px page, full browser height — so
// they're designed at their size on a 1920×1080 screen (320×1080) and scaled to the
// panel's width, each layer anchored to the panel's top, middle or bottom.
export const SKINNER_SURFACES = [
  { key: 'top', label: 'Top', w: 1280, h: 250, kind: 'band', hint: 'Desktop top banner — up to 1280 wide, 250 high' },
  { key: 'ipad', label: 'Top (iPad)', w: 1024, h: 250, kind: 'band', hint: 'Replaces the top banner on screens 1024px wide or less' },
  { key: 'left', label: 'Left', w: 320, h: 1080, kind: 'side', hint: 'Left side panel — designed at its 1920×1080-screen size, scales with the space beside the page' },
  { key: 'right', label: 'Right', w: 320, h: 1080, kind: 'side', hint: 'Right side panel — designed at its 1920×1080-screen size, scales with the space beside the page' },
  { key: 'bottom', label: 'Bottom', w: 1280, h: 250, kind: 'band', optional: true, hint: 'Bottom banner at the end of the page — optional' },
]
export const surfaceDef = (key) => SKINNER_SURFACES.find((s) => s.key === key)

export const DEFAULT_CLICK_TAGS = { top: 1, ipad: 1, left: 2, right: 2, bottom: 1 }

export function newSkinner() {
  return {
    version: 1,
    surface: 'top',
    hasBottom: false,
    // Where skinner.js / skinner.css are served from once uploaded. Empty = the files
    // in the ZIP next to index.html.
    cdnBase: '',
    pageBackground: '',
    clickTags: { ...DEFAULT_CLICK_TAGS },
    surfaces: Object.fromEntries(SKINNER_SURFACES.map((s) => [s.key, { elements: [], groups: [] }])),
  }
}

// Where a side-panel layer is pinned. 'auto' picks from where it sits on the design:
// top third → top, bottom third → bottom, otherwise middle.
export function resolveAnchor(el, surfaceH) {
  const a = el.skinAnchor
  if (a === 'top' || a === 'middle' || a === 'bottom') return a
  const center = (Number(el.y) || 0) + (Number(el.height) || 0) / 2
  if (center < surfaceH / 3) return 'top'
  if (center > (surfaceH * 2) / 3) return 'bottom'
  return 'middle'
}

// All surfaces with the active one's live layers folded in.
export function allSurfaces(state = useCanvasStore.getState()) {
  const sk = state.skinner
  if (!sk) return null
  return { ...sk.surfaces, [sk.surface]: { elements: state.elements, groups: state.groups } }
}

const resetHistory = () => useHistoryStore.setState({ past: [], future: [], coalesceKey: null })

// Turns the current banner into a skinner: its layers become the Top surface.
export function enterSkinner() {
  const s = useCanvasStore.getState()
  if (s.skinner) return
  const sk = newSkinner()
  const top = surfaceDef('top')
  useCanvasStore.setState({
    skinner: sk,
    canvasWidth: top.w,
    canvasHeight: top.h,
    animStopPoints: [],
    activeTemplate: null,
    selectedId: null,
  })
  resetHistory()
}

// Back to a normal banner, keeping the active surface's layers only.
export function exitSkinner(width = 970, height = 250) {
  useCanvasStore.setState({ skinner: null, canvasWidth: width, canvasHeight: height, selectedId: null })
  resetHistory()
}

export function switchSurface(key) {
  const s = useCanvasStore.getState()
  const sk = s.skinner
  const def = surfaceDef(key)
  if (!sk || !def || sk.surface === key) return
  const surfaces = allSurfaces(s)
  const next = surfaces[key] || { elements: [], groups: [] }
  useCanvasStore.setState({
    skinner: { ...sk, surface: key, surfaces },
    elements: next.elements,
    groups: next.groups,
    canvasWidth: def.w,
    canvasHeight: def.h,
    selectedId: null,
  })
  // Undo works within the surface being edited; a step from another surface would
  // restore that surface's layers onto this canvas.
  resetHistory()
}

export function updateSkinner(patch) {
  const sk = useCanvasStore.getState().skinner
  if (!sk) return
  useCanvasStore.setState({ skinner: { ...sk, ...patch } })
}

let copyCounter = 0
const freshId = (prefix) => `${prefix}_${Date.now().toString(36)}${(copyCounter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

// Copies one surface's layers onto another (replacing what's there), with new ids so
// both can live in the same exported page. Used for "same as Left" right panels.
export function copySurface(from, to) {
  const s = useCanvasStore.getState()
  const sk = s.skinner
  if (!sk || from === to) return
  const surfaces = allSurfaces(s)
  const src = surfaces[from] || { elements: [], groups: [] }
  const groupMap = {}
  const groups = src.groups.map((g) => { const id = freshId('grp'); groupMap[g.id] = id; return { ...g, id } })
  const elements = JSON.parse(JSON.stringify(src.elements)).map((el) => ({
    ...el,
    id: freshId(el.type || 'el'),
    folderId: el.folderId ? groupMap[el.folderId] || null : null,
  }))
  surfaces[to] = { elements, groups }
  if (sk.surface === to) {
    useCanvasStore.setState({ skinner: { ...sk, surfaces }, elements, groups, selectedId: null })
    resetHistory()
  } else {
    useCanvasStore.setState({ skinner: { ...sk, surfaces } })
  }
}
