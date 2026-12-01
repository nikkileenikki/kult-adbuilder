// The single definition of what every animation type does.
//
// The editor's timeline preview (Timeline.jsx) runs these tweens directly against the
// canvas; the exported banner (exportBanner.js) serialises the very same tweens into
// its generated script. Both used to carry their own hand-written copy of every type,
// and the two drifted: slide-in rendered differently in the preview than in the real
// banner, and values were pasted into the export's JavaScript unchecked (a negative
// offset produced `x:--400`, a syntax error). With one definition, a type added or
// changed here behaves identically in both, and the export only ever writes values
// that have been through this file's sanitising and JSON-escaped serialisation.
//
// Each animation becomes a list of plain-data GSAP calls:
//   { method: 'set' | 'to' | 'fromTo', from?: {...}, vars: {...}, position: seconds }
// Everything in `from`/`vars` is JSON-safe (numbers and strings only), which is what
// lets exportBanner write it out with JSON.stringify.

// A stored value as a finite number, or the fallback when it's missing, blank or not
// a number. (null/undefined/'' count as missing, matching the old `??` defaults while
// no longer letting an empty string through into generated code.)
export function num(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

const str = (value, fallback) => (typeof value === 'string' && value.trim() ? value : fallback)

/**
 * @param {object} anim  One entry of an element's `animations` array.
 * @param {object} el    The element it belongs to (for opacity, etc.).
 * @returns {Array<{method: string, from?: object, vars: object, position: number}>}
 */
export function animationTweens(anim, el) {
  const position = Math.max(0, num(anim.startTime, 0))
  // 0 or missing means "unset" and falls back to 1s, as before; the floor keeps a tiny
  // typed value from producing a zero-length tween that GSAP would treat as a set().
  const duration = Math.max(0.01, num(anim.duration, 1) || 1)
  const ease = str(anim.ease, 'power1.out')
  const legacyOffset = num(anim.offset, 400)
  const ox = num(anim.offsetX, legacyOffset)
  const oy = num(anim.offsetY, legacyOffset)
  const scaleParam = num(anim.scaleParam, 0)
  const origin = str(anim.transformOrigin, 'center center')
  const opacity = num(el?.opacity, 1)

  const timing = { duration, ease }
  const to = (vars) => ({ method: 'to', vars: { ...vars, ...timing }, position })
  const fromTo = (from, vars) => ({ method: 'fromTo', from, vars: { ...vars, ...timing }, position })
  const set = (vars) => ({ method: 'set', vars, position })

  switch (anim.type) {
    case 'fadeIn':       return [fromTo({ autoAlpha: 0 }, { autoAlpha: opacity })]
    case 'fadeOut':      return [to({ autoAlpha: 0 })]
    // Entrances use fromTo's default immediate render, so the element sits at its
    // starting offset from the moment the timeline is built and stays hidden until its
    // own start time (see the slide-in fix in Timeline.jsx's history).
    case 'slideLeft':    return [fromTo({ x: -ox }, { x: 0 })]
    case 'slideRight':   return [fromTo({ x: ox }, { x: 0 })]
    case 'slideUp':      return [fromTo({ y: -oy }, { y: 0 })]
    case 'slideDown':    return [fromTo({ y: oy }, { y: 0 })]
    case 'slideToLeft':  return [to({ x: -ox })]
    case 'slideToRight': return [to({ x: ox })]
    case 'slideToUp':    return [to({ y: -oy })]
    case 'slideToDown':  return [to({ y: oy })]
    case 'scaleFrom':    return [set({ transformOrigin: origin }), fromTo({ scale: scaleParam }, { scale: 1 })]
    case 'scaleTo':      return [set({ transformOrigin: origin }), to({ scale: scaleParam })]
    // legacy names, still found in saved banners
    case 'scaleIn':      return [fromTo({ scale: 0 }, { scale: 1 })]
    case 'scaleOut':     return [to({ scale: 0 })]
    case 'rotate90':     return [to({ rotation: 90 })]
    case 'rotate180':    return [to({ rotation: 180 })]
    case 'rotate270':    return [to({ rotation: 270 })]
    case 'rotate360':    return [to({ rotation: 360 })]
    case 'rotateCustom': return [to({ rotation: num(anim.rotateDeg, 0) })]
    default:             return []
  }
}

// Runs an animation's tweens on a live GSAP timeline (the editor preview).
export function addAnimationToTimeline(tl, target, anim, el) {
  for (const tw of animationTweens(anim, el)) {
    if (tw.method === 'fromTo') tl.fromTo(target, tw.from, tw.vars, tw.position)
    else tl[tw.method](target, tw.vars, tw.position)
  }
}

// JSON is valid JavaScript object-literal syntax; `<` is escaped so a value can never
// close the exported banner's <script> tag.
const literal = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c')

// The same tweens as source lines for the exported banner's generated script.
// `targetExpr` is a JavaScript expression for the element, e.g.
// "document.getElementById('text_1')".
export function animationToScript(targetExpr, anim, el) {
  return animationTweens(anim, el).map((tw) => (tw.method === 'fromTo'
    ? `tl.fromTo(${targetExpr},${literal(tw.from)},${literal(tw.vars)},${tw.position});`
    : `tl.${tw.method}(${targetExpr},${literal(tw.vars)},${tw.position});`))
}
