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

// How the side panels handle the space beside the page:
//  'pin'    — scaled to the panel's width; each layer pinned to its top, middle or bottom
//  'crop'   — never scaled: kept at design size against the page's edge, the outer edge
//             cropped when the space is narrower (stretched layers fill a wider one);
//             layers pinned to the top, middle or bottom
//  'height' — the whole design scales with the screen height; the stage takes the
//             panel's width, so layers keep to the page's edge or stretch across it
export const sideFit = (skinner) => (['height', 'crop'].includes(skinner?.sideFit) ? skinner.sideFit : 'pin')
// How the top and bottom panels (desktop and iPad) handle the panel's width:
//  'scale' — scaled to the panel's width; layers pinned to its top, middle or bottom
//  'crop'  — kept at their design size, centred, cropped left and right when narrower
export const bandFit = (skinner) => (skinner?.bandFit === 'crop' ? 'crop' : 'scale')
// The fit mode a panel uses (its data-fit in the export).
export const surfaceFit = (skinner, def) => (def.kind === 'band' ? bandFit(skinner) : sideFit(skinner))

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
  const { clickTags, clickTagCount, ...rest } = sk
  return { ...rest, surfaces }
}

export function newSkinner() {
  return {
    version: 1,
    surface: 'top',
    hasBottom: false,
    // Where skinner.js / skinner.css are served from once uploaded. Empty = the files
    // in the ZIP next to index.html.
    cdnBase: '',
    pageBackground: '',
    sideFit: 'pin',
    bandFit: 'scale',
    surfaces: Object.fromEntries(SKINNER_SURFACES.map((s) => [s.key, { elements: [], groups: [] }])),
  }
}

// Where a layer is pinned in its panel. Panels are scaled to their width, so their
// height in design pixels changes with the browser (side panels are as tall as the
// window; a top/bottom band gets taller in design terms as it narrows): each layer keeps
// its distance from the panel's top, middle or bottom, or with 'stretch' spans the
// panel's height (for backgrounds, so they always fill it). 'auto' picks from where the
// layer sits on the design: the bottom layer covering the whole design is a background
// → stretch; otherwise top third → top, bottom third → bottom, else middle.
export const PIN_OPTIONS = ['auto', 'top', 'middle', 'bottom', 'stretch']
export function resolveAnchor(el, surfaceH, { w, elements } = {}) {
  const a = el.skinAnchor
  if (a === 'top' || a === 'middle' || a === 'bottom' || a === 'stretch') return a
  if (isBackground(el, surfaceH, { w, elements })) return 'stretch'
  const y = Number(el.y) || 0, eh = Number(el.height) || 0
  const center = y + eh / 2
  if (center < surfaceH / 3) return 'top'
  if (center > (surfaceH * 2) / 3) return 'bottom'
  return 'middle'
}

// The panel's background: its bottom layer, covering the whole design (not text).
function isBackground(el, surfaceH, { w, elements } = {}) {
  if (!w || !elements || el.type === 'text') return false
  const x = Number(el.x) || 0, y = Number(el.y) || 0
  if (x > 0 || y > 0 || x + (Number(el.width) || 0) < w || y + (Number(el.height) || 0) < surfaceH) return false
  const lowest = elements.filter((e) => e.visible !== false).reduce((m, e) => ((e.zIndex || 0) < (m.zIndex || 0) ? e : m), el)
  return lowest.id === el.id
}

// Whether a layer stretches across the panel's width, keeping its left and right
// margins. The width only changes on side panels set to follow the screen height (the
// others scale to their width), where it fills the strip beside the design.
// el.skinStretchX: 'stretch' | 'fixed' | unset (auto: the background stretches).
export const STRETCH_X_OPTIONS = ['auto', 'fixed', 'stretch']
export function resolveStretchX(el, surfaceH, ctx = {}) {
  if (el.skinStretchX === 'stretch') return true
  if (el.skinStretchX === 'fixed') return false
  return isBackground(el, surfaceH, ctx)
}

// Whether layers on this surface are pinned vertically: not on side panels scaling the
// whole design with the screen height, nor on top/bottom panels kept at a fixed size
// (their height never changes).
export const surfacePins = (skinner, key) => {
  const def = surfaceDef(key)
  if (!def) return false
  return def.kind === 'band' ? bandFit(skinner) !== 'crop' : sideFit(skinner) !== 'height'
}
// Whether the panel's width changes in design px, so "Stretch width" has an effect:
// only side panels that don't scale to their width (fixed size, or screen height).
export const surfaceWidthVaries = (skinner, key) => surfaceDef(key)?.kind === 'side' && sideFit(skinner) !== 'pin'
// Whether the panel shrinks or grows its artwork with the panel's width.
export const surfaceScalesToWidth = (skinner, key) => {
  const def = surfaceDef(key)
  return !!def && (def.kind === 'band' ? bandFit(skinner) === 'scale' : sideFit(skinner) === 'pin')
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
