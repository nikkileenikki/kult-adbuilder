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
  { key: 'bottomIpad', label: 'Bottom (iPad)', w: 1024, h: 250, kind: 'band', optional: true, hint: 'Replaces the bottom banner on screens 1024px wide or less (left empty, the desktop bottom is used)' },
]
// An iPad panel and the desktop panel it stands in for.
export const IPAD_OF = { top: 'ipad', bottom: 'bottomIpad' }
export const surfaceDef = (key) => SKINNER_SURFACES.find((s) => s.key === key)

// Flashtalking takes any number of click tags; this only keeps a typo from asking for
// thousands in the manifest.
const MAX_CLICK_TAGS = 99
const clampTag = (n) => Math.max(1, Math.min(MAX_CLICK_TAGS, Math.round(Number(n) || 1)))

// Every panel scales its design to its width (the stage); how each layer reacts is set
// per layer (see resolveWidth / resolveHeight). Panel-wide fit modes (sideFit,
// bandFit) were replaced by those and are dropped by normalizeSkinner.
export const surfaceFit = () => 'scale'

// The panels that make up the skinner, in page order.
export const activeSurfaceDefs = (skinner) =>
  SKINNER_SURFACES.filter((d) => !d.optional || !!skinner?.hasBottom)

// The manifest's click tag count: the highest tag any clickthrough layer uses. Panels
// have no click of their own; clicks come only from clickthrough layers.
export function skinnerClickTagCount(skinner, surfaces) {
  const used = activeSurfaceDefs(skinner).flatMap((d) => (surfaces[d.key]?.elements || [])
    .filter((e) => e.visible && e.type === 'clickthrough')
    .map((e) => clampTag(e.clickIndex)))
  return Math.max(1, ...used)
}

// Fixes up a skinner saved before a panel existed (e.g. Bottom (iPad)).
export function normalizeSkinner(sk) {
  const surfaces = { ...(sk.surfaces || {}) }
  for (const d of SKINNER_SURFACES) if (!surfaces[d.key]) surfaces[d.key] = { elements: [], groups: [] }
  // Panel click tags (clickTags / clickTagCount) were dropped for clickthrough layers.
  // Panel-wide fit modes were replaced by each layer's Width and Height.
  const { clickTags, clickTagCount, bandFit, sideFit, ...rest } = sk // eslint-disable-line no-unused-vars
  return { ...rest, surfaces }
}

export function newSkinner() {
  return {
    version: 1,
    surface: 'top',
    hasBottom: false,
    // Where the runtime .js / .css are served from once uploaded. Empty = inlined
    // into index.html.
    cdnBase: '',
    pageBackground: '',
    surfaces: Object.fromEntries(SKINNER_SURFACES.map((s) => [s.key, { elements: [], groups: [] }])),
  }
}

// How a layer sits in its panel. Every panel scales its design to its width, so the
// panel's height in design px changes with the browser (side panels are as tall as the
// window; a top/bottom band gets taller in design terms as it narrows).
//
// Pin (el.skinAnchor): which edge of the panel it keeps its distance from vertically —
// 'top', 'middle' or 'bottom'; 'auto' picks from where it sits on the design (top
// third → top, bottom third → bottom, else middle). (A legacy 'stretch' pin is read
// as Height: Stretch.)
export const PIN_OPTIONS = ['auto', 'top', 'middle', 'bottom']
export function resolveAnchor(el, surfaceH) {
  const a = el.skinAnchor
  if (a === 'top' || a === 'middle' || a === 'bottom') return a
  const y = Number(el.y) || 0, eh = Number(el.height) || 0
  const center = y + eh / 2
  if (center < surfaceH / 3) return 'top'
  if (center > (surfaceH * 2) / 3) return 'bottom'
  return 'middle'
}

// Horizontal pin for a fixed-width layer (el.skinAnchorX): which edge of the panel it
// keeps its on-screen distance from, so a narrower panel crops it from the other side —
// 'left', 'center' or 'right'. 'auto': centred on a top/bottom panel, and kept to the
// page's edge on a side panel (right on the left panel, left on the right panel).
export const PIN_X_OPTIONS = ['auto', 'left', 'center', 'right']
export function resolveAnchorX(el, def) {
  const a = el.skinAnchorX
  if (a === 'left' || a === 'center' || a === 'right') return a
  if (def?.kind === 'band') return 'center'
  return def?.key === 'left' ? 'right' : 'left'
}

// Width (el.skinStretchX) and Height (el.skinHeight), each:
//  'responsive' — scales with the panel (its width)
//  'fixed'      — keeps its design size on screen, never scaled: horizontally centred
//                 on a top/bottom panel and kept to the page's edge on a side panel,
//                 so a narrower panel crops it rather than shrinking it
//  'stretch'    — fills the panel, keeping its margins on either side
// Unset: responsive, except that the panel's background (its bottom layer covering the
// whole design) stretches to the panel's height so it always fills it.
export const SIZE_OPTIONS = ['responsive', 'fixed', 'stretch']
const sizeMode = (v) => (v === 'fixed' || v === 'stretch' || v === 'responsive' ? v : null)
export function resolveWidth(el) {
  return sizeMode(el.skinStretchX) || 'responsive'
}
export function resolveHeight(el, surfaceH, ctx = {}) {
  const m = sizeMode(el.skinHeight)
  if (m) return m
  if (el.skinAnchor === 'stretch') return 'stretch'
  return isBackground(el, surfaceH, ctx) ? 'stretch' : 'responsive'
}

// A responsive layer's maximum on-screen size on a side panel (px; 0 = no limit).
// el.skinMaxW / el.skinMaxH: a number, 0 for no limit, or unset for the default —
// for the width, the layer's design width (so it never grows past its design size as
// the panel widens), except for the panel's background, which always fills it; for
// the height, no limit.
export function resolveMaxSize(el, def, ctx = {}) {
  if (def?.kind !== 'side') return { mw: 0, mh: 0 }
  const n = (v) => Math.max(0, Math.round(Number(v) || 0))
  const set = (v) => v !== undefined && v !== null && v !== ''
  const mw = set(el.skinMaxW) ? n(el.skinMaxW) : (isBackground(el, def.h, ctx) ? 0 : n(el.width))
  const mh = set(el.skinMaxH) ? n(el.skinMaxH) : 0
  return { mw, mh }
}

// The panel's background: its bottom layer, covering the whole design (not text).
function isBackground(el, surfaceH, { w, elements } = {}) {
  if (!w || !elements || el.type === 'text') return false
  const x = Number(el.x) || 0, y = Number(el.y) || 0
  if (x > 0 || y > 0 || x + (Number(el.width) || 0) < w || y + (Number(el.height) || 0) < surfaceH) return false
  const lowest = elements.filter((e) => e.visible !== false).reduce((m, e) => ((e.zIndex || 0) < (m.zIndex || 0) ? e : m), el)
  return lowest.id === el.id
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

// Starts a new, empty skinner (from the Template Gallery), replacing what's open.
export function startSkinner() {
  useCanvasStore.setState({ skinner: null, elements: [], groups: [], selectedId: null, animDuration: 5, animLoop: 1 })
  enterSkinner()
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
