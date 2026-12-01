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
// lets exportBanner write it out with JSON.stringify. A tween may also carry
// `split: 'chars' | 'words'`: it then runs on the text's letters or words (see
// textSplit.js) instead of the element itself.

import { splitText } from './textSplit.js'

// A stored value as a finite number, or the fallback when it's missing, blank or not
// a number. (null/undefined/'' count as missing, matching the old `??` defaults while
// no longer letting an empty string through into generated code.)
export function num(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

// Fully open clip, extending well past every edge so nothing drawn outside the element
// (shadow, glow, stroke) is cut off once a wipe has finished.
const WIPE_OPEN = 'inset(-100% -100% -100% -100%)'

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

  // Repeat: extra plays after the first (capped — an endless tween inside the banner's
  // timeline would make the timeline itself endless, breaking Loop, stop points and
  // video export). Yoyo plays alternate repeats backwards; repeatDelay is the pause
  // between plays. Only written when a repeat is set, so animations without one
  // serialise exactly as before.
  const { repeat, yoyo, repeatDelay, span } = repeatInfo(anim, duration)
  const timing = { duration, ease, ...(repeat ? { repeat, yoyo, repeatDelay } : {}) }
  // A wipe that ends played backwards (yoyo, odd repeat count) finishes covered, so it
  // must not snap open at the end.
  const endsForward = !(yoyo && repeat % 2 === 1)
  const strength = Math.max(0, num(anim.strength, 1))
  // Attention effects: one cycle per `duration`, returning the element to where it was
  // (values are relative, so a pulse works on an element already moved or scaled). Their
  // motion is set by the keyframes, so the overall ease is linear.
  const cycle = (keyframes, easeEach = 'sine.inOut') => ({
    method: 'to', vars: { keyframes: { ...keyframes, easeEach }, ...timing, ease: 'none' }, position })
  const rel = (n) => (n >= 0 ? `+=${round3(n)}` : `-=${round3(-n)}`)
  const to = (vars) => ({ method: 'to', vars: { ...vars, ...timing }, position })
  const fromTo = (from, vars) => ({ method: 'fromTo', from, vars: { ...vars, ...timing }, position })
  const set = (vars, at = position) => ({ method: 'set', vars, position: at })
  // Rotations pivot on the stored origin when the animation has one. Older rotations
  // never stored it and keep rotating about whatever origin is in effect, as before.
  const pivot = typeof anim.transformOrigin === 'string' && anim.transformOrigin.trim()
    ? [set({ transformOrigin: anim.transformOrigin })] : []
  const blurPx = Math.max(0, num(anim.blurPx, 10))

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
    case 'rotate90':     return [...pivot, to({ rotation: 90 })]
    case 'rotate180':    return [...pivot, to({ rotation: 180 })]
    case 'rotate270':    return [...pivot, to({ rotation: 270 })]
    case 'rotate360':    return [...pivot, to({ rotation: 360 })]
    case 'rotateCustom': return [...pivot, to({ rotation: num(anim.rotateDeg, 0) })]
    // Wipe: the element is uncovered from one edge, like a mask sliding off it. The
    // revealing edge travels 100% → 0% of the element, so the reveal takes exactly the
    // animation's duration and follows its ease. The other axis is held open at -100%,
    // and once the wipe finishes the clip opens fully outward — a clip that stopped at
    // the element's own edges (inset 0) would permanently cut off any shadow or glow
    // drawn outside them. A timeline set() reverts correctly when scrubbed backwards.
    case 'wipeLeft':     return [fromTo({ clipPath: 'inset(-100% 100% -100% 0%)' }, { clipPath: 'inset(-100% 0% -100% 0%)' }), ...(endsForward ? [set({ clipPath: WIPE_OPEN }, position + span)] : [])]
    case 'wipeRight':    return [fromTo({ clipPath: 'inset(-100% 0% -100% 100%)' }, { clipPath: 'inset(-100% 0% -100% 0%)' }), ...(endsForward ? [set({ clipPath: WIPE_OPEN }, position + span)] : [])]
    case 'wipeUp':       return [fromTo({ clipPath: 'inset(0% -100% 100% -100%)' }, { clipPath: 'inset(0% -100% 0% -100%)' }), ...(endsForward ? [set({ clipPath: WIPE_OPEN }, position + span)] : [])]
    case 'wipeDown':     return [fromTo({ clipPath: 'inset(100% -100% 0% -100%)' }, { clipPath: 'inset(0% -100% 0% -100%)' }), ...(endsForward ? [set({ clipPath: WIPE_OPEN }, position + span)] : [])]
    // Blur in: starts blurred and transparent, sharpens and fades up into place.
    case 'blurIn':       return [fromTo({ filter: `blur(${blurPx}px)`, autoAlpha: 0 }, { filter: 'blur(0px)', autoAlpha: opacity })]
    // Attention effects, for calling the eye to an element (typically the CTA).
    case 'pulse': {
      const a = 0.08 * strength
      return [...pivot, cycle({ '50%': { scale: rel(a) }, '100%': { scale: rel(-a) } })]
    }
    case 'heartbeat': {
      const a = 0.15 * strength
      return [...pivot, cycle({ '14%': { scale: rel(a) }, '28%': { scale: rel(-a) }, '42%': { scale: rel(a) }, '70%': { scale: rel(-a) }, '100%': {} }, 'power1.inOut')]
    }
    case 'shake': {
      const a = 8 * strength
      return [cycle({ '10%': { x: rel(-a) }, '30%': { x: rel(2 * a) }, '50%': { x: rel(-2 * a) }, '70%': { x: rel(2 * a) }, '90%': { x: rel(-1.5 * a) }, '100%': { x: rel(0.5 * a) } })]
    }
    case 'bounce': {
      const a = 15 * strength
      return [cycle({ '30%': { y: rel(-a) }, '50%': { y: rel(a) }, '65%': { y: rel(-0.4 * a) }, '80%': { y: rel(0.4 * a) }, '100%': {} }, 'power1.inOut')]
    }
    // Text reveals: the text is split into letters or words (utils/textSplit.js) and
    // each piece plays in turn. One piece's own duration plus the stagger spread across
    // all of them adds up to the animation's duration, so its timeline bar is accurate
    // whatever the text's length. Pieces fade to fully opaque — the layer's own opacity
    // still applies on top, from the layer itself. Repeat (in `timing`) repeats the
    // whole sequence, not each piece, in both GSAP versions in use.
    case 'revealLetters':
    case 'revealWords':
    case 'typewriter': {
      if (el?.type !== 'text') return []
      const words = anim.type === 'revealWords'
      const piece = anim.type === 'typewriter' ? Math.min(0.01, duration) : round3(duration * (words ? 0.4 : 0.25))
      const reveal = { duration: piece, stagger: { amount: round3(Math.max(0, duration - piece)) } }
      return [{
        method: 'fromTo',
        split: words ? 'words' : 'chars',
        from: words ? { autoAlpha: 0, yPercent: 60 } : { autoAlpha: 0 },
        vars: { ...(words ? { autoAlpha: 1, yPercent: 0 } : { autoAlpha: 1 }), ...timing, ...reveal },
        position,
      }]
    }
    // Keyframes: the layer moves through a series of poses (position offset, scale,
    // rotation, opacity) — a motion path when only x/y change. Like the other
    // entrances, it sits at its first pose from the start until it plays. The chosen
    // ease applies between each pair of poses.
    case 'keyframes': {
      const steps = keyframeSteps(anim.keyframes)
      if (steps.length < 2) return []
      const pose = (s) => ({ x: s.x, y: s.y, scale: s.scale, rotation: s.rotation, autoAlpha: round3((s.opacity / 100) * opacity) })
      const frames = {}
      steps.slice(1).forEach((s) => { frames[`${s.at}%`] = pose(s) })
      return [...pivot, { method: 'fromTo', from: pose(steps[0]), vars: { keyframes: { ...frames, easeEach: ease }, ...timing, ease: 'none' }, position }]
    }
    default:             return []
  }
}

const round3 = (n) => Math.round(n * 1000) / 1000

// A keyframe animation's stored steps, cleaned up: numbers only, at most 12, ordered
// by time, the first at 0% and the last at 100%, no two at the same time.
export function keyframeSteps(list) {
  if (!Array.isArray(list)) return []
  const clean = list.slice(0, 12).filter((s) => s && typeof s === 'object').map((s) => ({
    at: Math.max(0, Math.min(100, round3(num(s.at, 0)))),
    x: round3(num(s.x, 0)),
    y: round3(num(s.y, 0)),
    scale: round3(Math.max(0, num(s.scale, 1))),
    rotation: round3(num(s.rotation, 0)),
    opacity: Math.max(0, Math.min(100, round3(num(s.opacity, 100)))),
  }))
  if (clean.length < 2) return clean
  clean.sort((a, b) => a.at - b.at)
  clean[0].at = 0
  clean[clean.length - 1].at = 100
  return clean.filter((s, i) => i === clean.length - 1 || s.at !== clean[i + 1].at)
}

// Repeat settings for an animation, and the total time it occupies on the timeline.
export function repeatInfo(anim, duration = Math.max(0.01, num(anim.duration, 1) || 1)) {
  const repeat = Math.max(0, Math.min(20, Math.round(num(anim.repeat, 0))))
  const yoyo = repeat > 0 && anim.yoyo === true
  const repeatDelay = repeat > 0 ? Math.max(0, num(anim.repeatDelay, 0)) : 0
  return { repeat, yoyo, repeatDelay, span: duration * (repeat + 1) + repeatDelay * repeat }
}

// Runs an animation's tweens on a live GSAP timeline (the editor preview).
export function addAnimationToTimeline(tl, target, anim, el) {
  for (const tw of animationTweens(anim, el)) {
    // A text reveal's tween runs on the text's letters or words rather than the layer.
    const t = tw.split ? splitText(target, tw.split) : target
    if (tw.split && !t.length) continue
    if (tw.method === 'fromTo') tl.fromTo(t, tw.from, tw.vars, tw.position)
    else tl[tw.method](t, tw.vars, tw.position)
  }
}

// Whether any of these elements' animations needs the text splitter in the exported
// banner's script.
export function needsTextSplit(elements) {
  return (elements || []).some((el) => el.visible && (el.animations || []).some((a) => animationTweens(a, el).some((tw) => tw.split)))
}

// The splitter as a script statement for the exported banner: the same function the
// preview runs (textSplit.js), defined as `ktSplitText`. Its source is wrapped in
// parentheses and assigned, so it works whatever name a minifier gave it.
export function textSplitScript() {
  const src = splitText.toString()
  // Never expected; guards the <script> it is written into.
  if (/<\/script/i.test(src)) throw new Error('text splitter source cannot be embedded')
  return `var ktSplitText = (${src});`
}

// JSON is valid JavaScript object-literal syntax; `<` is escaped so a value can never
// close the exported banner's <script> tag.
const literal = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c')

// The same tweens as source lines for the exported banner's generated script.
// `targetExpr` is a JavaScript expression for the element, e.g.
// "document.getElementById('text_1')".
export function animationToScript(targetExpr, anim, el) {
  return animationTweens(anim, el).map((tw) => {
    // `split` is only ever 'chars' or 'words' (set above, never from stored data).
    const target = tw.split ? `ktSplitText(${targetExpr},${literal(tw.split)})` : targetExpr
    return tw.method === 'fromTo'
      ? `tl.fromTo(${target},${literal(tw.from)},${literal(tw.vars)},${tw.position});`
      : `tl.${tw.method}(${target},${literal(tw.vars)},${tw.position});`
  })
}
