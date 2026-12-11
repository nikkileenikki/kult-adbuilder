// Compiles a skinner (see skinner.js) into a Flashtalking-ready page: index.html, the
// manifest, the shared runtime (skinner.js + skinner.css) and the images.
//
// Kept apart from exportBanner.js so normal banners can't be affected: it only *uses*
// exportBanner's element and animation builders (the same code that renders a banner's
// layers, so a layer looks and animates the same in both), and adds the panel layout.
//
// Runtime files: SKINNER_RUNTIME_JS / _CSS are generic — nothing in them is specific to
// one ad — so a single upload to the CDN serves every skinner. Their filenames carry a
// version: change the runtime → bump RUNTIME_VERSION, so live campaigns that point at
// the old files keep working unchanged.

import JSZip from 'jszip'
import {
  buildElementsHTML, buildElementHTML, buildAnimationJS, buildClickTagJS, buildTrackingJS, buildHoverEffectJS,
  buildVideoCueJS, buildManifestJS, escapeHtml,
} from './exportBanner.js'
import { resolveAnchor, resolveAnchorX, resolveWidth, resolveHeight, resolveMaxSize, allSurfaces, skinnerClickTagCount, activeSurfaceDefs, IPAD_OF } from './skinner.js'

export const RUNTIME_VERSION = 'v10'
export const RUNTIME_JS_FILE = `kult-skinner-${RUNTIME_VERSION}.js`
export const RUNTIME_CSS_FILE = `kult-skinner-${RUNTIME_VERSION}.css`

// Panel ids and classes per surface.
const PANEL = {
  top: { id: 'ktTop', cls: 'kt-band kt-top kt-top-desktop' },
  ipad: { id: 'ktTopIpad', cls: 'kt-band kt-top kt-top-ipad' },
  left: { id: 'ktLeft', cls: 'kt-side kt-left' },
  right: { id: 'ktRight', cls: 'kt-side kt-right' },
  bottom: { id: 'ktBottom', cls: 'kt-band kt-bottom kt-bottom-desktop' },
  bottomIpad: { id: 'ktBottomIpad', cls: 'kt-band kt-bottom kt-bottom-ipad' },
}

export const SKINNER_RUNTIME_CSS = `/* Kult skinner runtime ${RUNTIME_VERSION} — shared by every skinner; see exportSkinner.js */
html{background:var(--kt-page-bg,transparent)}
body{margin:0;padding:0 var(--kt-pad,0px);min-height:100vh;position:relative;box-sizing:border-box}
.kt-panel{position:relative;overflow:hidden;opacity:0}
.kt-stage{position:absolute;left:0;top:0;transform-origin:0 0;--kt-inv:1}
.kt-band{width:100%;max-width:var(--kt-content-w,1280px);margin:0 auto;height:250px;z-index:10}
.kt-top-ipad,.kt-bottom-ipad{display:none}
@media only screen and (max-width:1024px){.kt-top-desktop,.kt-bottom-desktop{display:none}.kt-top-ipad,.kt-bottom-ipad{display:block}}
.kt-side{position:fixed;top:0;height:100%;width:calc(var(--kt-side-w,0px) + 1px);z-index:40}
.kt-left{left:var(--kt-side-margin,0px)}
.kt-right{right:var(--kt-side-margin,0px)}
.kt-no-sides .kt-side{display:none}
.kt-bottom{position:absolute;left:0;right:0;bottom:0}
@media only screen and (max-height:250px){.kt-bottom{display:none}}
`

// Layout: the publisher's content is 1280 wide and centred; each side panel takes the
// space beside it (hidden below 150px, at most 600px, hugging the content when wider).
// Widths come from the page's client width, which leaves out a classic scrollbar, so the
// side panels and the top/bottom bands meet edge to edge (innerWidth counts the
// scrollbar, which used to squeeze the bands and open a gap around their artwork).
// Every stage is its design scaled to its panel's width, and stretched to the panel's
// height (so a band narrower than its design gets taller in design px). Layers then
// keep to the panel's top, middle or bottom, and are responsive, fixed or stretched
// in each direction (see surfaceHTML). Each stage gets --kt-inv (1 / its scale), which
// fixed layers use to undo the scale.
// Panels have no click of their own: clicks come from clickthrough layers.
// On start the runtime posts { type: "kultSkinBottom", hasBottom, height: 250 } to
// window.top, for the KULT skin loader to reserve room for a bottom panel or not.
export const SKINNER_RUNTIME_JS = `/* Kult skinner runtime ${RUNTIME_VERSION} — shared by every skinner; see exportSkinner.js */
(function () {
  var CONTENT_W = 1280, MIN_SIDE = 150, MAX_SIDE = 600;
  function layout() {
    var root = document.documentElement;
    var vw = root.clientWidth || window.innerWidth;
    var pw = Math.max(0, Math.floor((vw - CONTENT_W) / 2));
    if (pw < MIN_SIDE) pw = 0;
    var side = Math.min(pw, MAX_SIDE);
    root.style.setProperty('--kt-pad', pw + 'px');
    root.style.setProperty('--kt-content-w', (pw ? vw - 2 * pw : CONTENT_W) + 'px');
    root.style.setProperty('--kt-side-w', side + 'px');
    root.style.setProperty('--kt-side-margin', (pw - side) + 'px');
    document.body.classList.toggle('kt-no-sides', pw === 0);
    var stages = document.querySelectorAll('.kt-stage');
    for (var i = 0; i < stages.length; i++) {
      var st = stages[i], panel = st.parentNode;
      var w = +st.getAttribute('data-w'), h = +st.getAttribute('data-h');
      var pwid = panel.clientWidth, phei = panel.clientHeight;
      if (!pwid || !phei || !w || !h) continue;
      var s = pwid / w;
      st.style.height = (phei / s) + 'px';
      st.style.transform = 'scale(' + s + ')';
      st.style.setProperty('--kt-inv', String(1 / s));
    }
  }
  function entrance() {
    var q = function (s) { return document.querySelectorAll(s); };
    if (!window.gsap) { var all = q('.kt-panel'); for (var i = 0; i < all.length; i++) all[i].style.opacity = 1; return; }
    var tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    tl.fromTo(q('.kt-top'), { opacity: 0, y: -20 }, { opacity: 1, y: 0, duration: 0.6 })
      .fromTo(q('.kt-side'), { opacity: 0 }, { opacity: 1, duration: 0.55 }, '-=0.4')
      .fromTo(q('.kt-bottom'), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5 }, '-=0.3');
  }
  // Tell the KULT skin loader on the publisher page whether this skinner has a bottom
  // panel, so it only reserves room for one when there is one:
  //   { type: "kultSkinBottom", hasBottom: true|false, height: 250 }
  function tellLoader() {
    var msg = { type: 'kultSkinBottom', hasBottom: !!document.querySelector('.kt-bottom'), height: 250 };
    try { window.top.postMessage(msg, '*'); } catch (e) {}
  }
  function init() {
    tellLoader();
    layout();
    entrance();
    if (typeof window.ktSkinnerAd === 'function') window.ktSkinnerAd();
  }
  window.addEventListener('resize', layout);
  if (document.readyState === 'complete') init(); else window.addEventListener('load', init);
})();
`

const reEscape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// One surface's layers as HTML, each laid out in its panel (the stage, in design px,
// scaled to the panel's width and as tall as the panel):
//  - vertically, kept to the stage's top, middle or bottom (resolveAnchor);
//  - in each direction (resolveWidth / resolveHeight):
//      responsive — its design size and margins, scaled with the stage;
//      stretch    — stretches with the panel, keeping its share of it (a full-size
//                   layer fills it; others keep their margins in proportion);
//      fixed      — its on-screen size and distances stay at design px: lengths are
//                   multiplied by the stage's --kt-inv. Horizontally it keeps its
//                   distance from the panel's left, centre or right (resolveAnchorX), so
//                   a narrower panel crops it from the other side(s).
//    Responsive may have a maximum on-screen width / height (skinMaxW / skinMaxH);
//    see layerGeometry.
//    Fixed in both directions, the layer is scaled by --kt-inv instead (the CSS
//    "scale" property, about its centre, separate from the transform that rotation and
//    animations use), so text and everything else in it keeps its design size too.
// Each element's inline style from exportBanner starts
// "position:absolute;left:Xpx;top:Ypx;width:Wpx;height:Hpx;" (other attributes, like an
// image's src/alt, may sit between its id and its style); that geometry is rewritten.
// A layer whose markup doesn't match is reported rather than silently left in place.
export function surfaceHTML(def, surface) {
  const all = surface.elements || []
  const ctx = { w: def.w, elements: all }
  const modes = (el) => ({ wm: resolveWidth(el), hm: resolveHeight(el, def.h, ctx) })
  // A stretched or partly fixed image covers its box rather than distorting.
  const prepared = all.map((el) => {
    if (el.type !== 'image' || (el.objectFit || 'fill') !== 'fill') return el
    const { wm, hm } = modes(el)
    return wm === hm && wm !== 'stretch' ? el : { ...el, objectFit: 'cover' }
  })
  const sorted = [...prepared].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0))
  let html = buildElementsHTML(sorted, surface.groups || [])
  sorted.forEach((el) => {
    if (!el.visible) return
    const { wm, hm } = modes(el)
    const v = resolveAnchor(el, def.h)
    const mx = resolveMaxSize(el, def, ctx)
    if (wm === 'responsive' && hm === 'responsive' && v === 'top' && !mx.mw && !mx.mh) return
    const re = new RegExp(`(id="${reEscape(el.id)}"[^>]*?style=")position:absolute;left:${reEscape(el.x)}px;top:${reEscape(el.y)}px;width:${reEscape(el.width)}px;height:${reEscape(el.height)}px;`)
    if (!re.test(html)) throw new Error(`Couldn't lay out layer ${el.id} on the ${def.label} panel.`)
    const geom = layerGeometry(def, v, wm, hm, el, mx)
    if (!/(^|;)(scale|translate):/.test(geom)) {
      html = html.replace(re, (_, head) => `${head}position:absolute;${geom}`)
      return
    }
    // A layer scaled with the CSS scale / translate properties is wrapped in a box that
    // carries them: GSAP clears those properties on any element it animates (folding
    // them into its transform once, so they'd stop following the panel), and the
    // layer's own transform stays free for its rotation and animations.
    const outer = buildElementHTML(el)
    if (!outer || !html.includes(outer)) throw new Error(`Couldn't lay out layer ${el.id} on the ${def.label} panel.`)
    const inner = outer.replace(re, (_, head) => `${head}position:absolute;left:0px;top:0px;width:100%;height:100%;`)
    html = html.replace(outer, () => `<div class="kt-fit" style="position:absolute;${geom}z-index:${Number(el.zIndex) || 0};">${inner}</div>`)
  })
  return html
}

const num = (v) => +(+v).toFixed(3)
// "a + b·inv − c" as a CSS length (any term may be 0); base is '' or '50%'.
function len(base, px, invPx, minus = 0) {
  const parts = []
  if (base) parts.push(base)
  if (num(px)) parts.push(`${num(px)}px`)
  if (num(invPx)) parts.push(`${num(invPx)}px * var(--kt-inv)`)
  let out = parts.join(' + ') || '0px'
  if (num(minus)) out += ` - ${num(minus)}px`
  return parts.length <= 1 && !num(minus) && !out.includes('var(') ? out : `calc(${out})`
}

function layerGeometry(def, v, wm, hm, el, mx = { mw: 0, mh: 0 }) {
  const x = Number(el.x) || 0, y = Number(el.y) || 0
  const w = Number(el.width) || 0, h = Number(el.height) || 0
  const right = def.w - (x + w), below = def.h - (y + h)
  // Fixed both ways: keep the box at design size and scale it by --kt-inv about its
  // centre, so its centre must land where a fixed box's centre would.
  const both = wm === 'fixed' && hm === 'fixed'
  const half = (d) => (both ? d / 2 : 0)
  const fixLen = (d) => (both ? `${d}px` : len('', 0, d))

  let horiz
  const pct = (v, of) => `${num((v / of) * 100)}%`
  if (wm === 'stretch') horiz = `left:${pct(x, def.w)};width:${pct(w, def.w)};`
  else if (wm === 'responsive') horiz = `left:${x}px;width:${w}px;`
  else {
    const hx = resolveAnchorX(el, def)
    if (hx === 'center') horiz = `left:${len('50%', 0, x - def.w / 2 + half(w), half(w))};width:${fixLen(w)};`
    else if (hx === 'right') horiz = `left:auto;right:${len('', 0, right + half(w), half(w))};width:${fixLen(w)};`
    else horiz = `left:${len('', 0, x + half(w), half(w))};width:${fixLen(w)};`
  }

  let vert
  if (hm === 'stretch') vert = `top:${pct(y, def.h)};height:${pct(h, def.h)};`
  else if (hm === 'responsive') {
    vert = {
      top: `top:${y}px;`,
      bottom: `top:auto;bottom:${below}px;`,
      middle: `top:${len('50%', y - def.h / 2, 0)};`,
    }[v] + `height:${h}px;`
  } else {
    vert = {
      top: `top:${len('', 0, y + half(h), half(h))};`,
      bottom: `top:auto;bottom:${len('', 0, below + half(h), half(h))};`,
      middle: `top:${len('50%', 0, y - def.h / 2 + half(h), half(h))};`,
    }[v] + `height:${fixLen(h)};`
  }
  // Responsive with a maximum on-screen size (el.skinMaxW / el.skinMaxH, px): it scales
  // with the panel until it reaches that size.
  const { mw: mwSet, mh: mhSet } = mx
  const mw = wm === 'responsive' ? mwSet : 0, mh = hm === 'responsive' ? mhSet : 0
  // Which edge a capped layer keeps: the page's edge on a side panel, else its centre.
  const keepX = def.key === 'left' ? 'right' : def.key === 'right' ? 'left' : 'center'
  if ((mw || mh) && wm === 'responsive' && hm === 'responsive') {
    // Both responsive: one factor for the whole layer (proportions and text kept),
    // scaled about its centre, then moved back so its kept edges stay put.
    const terms = ['1']
    if (mw && w) terms.push(`${num(mw / w)} * var(--kt-inv)`)
    if (mh && h) terms.push(`${num(mh / h)} * var(--kt-inv)`)
    const f = `min(${terms.join(', ')})`
    const shift = (d, sign) => (sign ? `calc(${num(sign * d / 2)}px * (1 - ${f}))` : '0px')
    const tx = shift(w, keepX === 'right' ? 1 : keepX === 'left' ? -1 : 0)
    const ty = shift(h, v === 'top' ? -1 : v === 'bottom' ? 1 : 0)
    return `${horiz}${vert}scale:${f};translate:${tx} ${ty};`
  }
  if (mw) {
    const cw = `min(${w}px, calc(${mw}px * var(--kt-inv)))`
    horiz = keepX === 'right' ? `left:auto;right:${num(right)}px;width:${cw};`
      : keepX === 'left' ? `left:${x}px;width:${cw};`
      : `left:calc(${num(x + w / 2)}px - ${cw} / 2);width:${cw};`
  }
  if (mh) {
    const ch = `min(${h}px, calc(${mh}px * var(--kt-inv)))`
    vert = {
      top: `top:${y}px;height:${ch};`,
      bottom: `top:auto;bottom:${num(below)}px;height:${ch};`,
      middle: `top:calc(50% + ${num(y + h / 2 - def.h / 2)}px - ${ch} / 2);height:${ch};`,
    }[v]
  }
  return `${horiz}${vert}${both ? 'scale:var(--kt-inv);' : ''}`
}


const activeDefs = activeSurfaceDefs

const hasLayers = (surf) => (surf?.elements || []).some((e) => e.visible !== false)

// The panels exported: an iPad panel left empty is dropped, and its desktop panel is
// then shown at every width (it loses its "-desktop" class, which hides it on iPad).
function exportDefs(skinner, surfaces) {
  return activeDefs(skinner).filter((d) => !Object.values(IPAD_OF).includes(d.key) || hasLayers(surfaces[d.key]))
}
function panelClass(key, defs) {
  const cls = PANEL[key].cls
  const ipad = IPAD_OF[key]
  return ipad && !defs.some((d) => d.key === ipad) ? cls.replace(/ kt-(top|bottom)-desktop/, '') : cls
}

function buildPage({ skinner, surfaces, bannerName, animDuration, animLoop, preview, cssHref, jsHref }) {
  const defs = exportDefs(skinner, surfaces)
  const all = defs.flatMap((d) => surfaces[d.key]?.elements || [])
  const allSorted = [...all].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0))

  const panels = defs.map((d) => {
    const p = PANEL[d.key]
    return `<div class="kt-panel ${panelClass(d.key, defs)}" id="${p.id}">
  <div class="kt-stage" data-w="${d.w}" data-h="${d.h}" data-kind="${d.kind}" style="width:${d.w}px;height:${d.h}px">
    ${surfaceHTML(d, surfaces[d.key] || {})}
  </div>
</div>`
  })
  // Top panels first, then the page content, then the side and bottom panels.
  const top = panels.filter((_, i) => defs[i].key === 'top' || defs[i].key === 'ipad').join('\n')
  const rest = panels.filter((_, i) => defs[i].key !== 'top' && defs[i].key !== 'ipad').join('\n')

  const animJS = buildAnimationJS(allSorted, [], animDuration, animLoop)
  const adJS = [
    buildClickTagJS(allSorted),
    buildTrackingJS(allSorted),
    buildHoverEffectJS(allSorted),
    buildVideoCueJS(allSorted),
  ].filter(Boolean).join('\n')

  const bg = skinner.pageBackground ? `\n  <style>:root{--kt-page-bg:${String(skinner.pageBackground).replace(/[;{}<>]/g, '')}}</style>` : ''
  // Without a CDN URL the runtime is inlined, so the page can never lose it (opened
  // straight from inside the ZIP, say). With one, a CDN file that fails to load (not
  // uploaded yet) falls back to the copy shipped next to index.html: without the
  // runtime the panels aren't laid out and stretched layers follow the window instead.
  const inline = preview || !cssHref
  const cssTag = inline ? `<style>\n${SKINNER_RUNTIME_CSS}\n</style>`
    : `<link rel="stylesheet" href="${escapeHtml(cssHref)}" onerror="this.onerror=null;this.href='${RUNTIME_CSS_FILE}'" />`
  const jsTag = inline ? `<script>\n${SKINNER_RUNTIME_JS}\n<\/script>`
    : `<script src="${escapeHtml(jsHref)}" onerror="var s=document.createElement('script');s.src='${RUNTIME_JS_FILE}';document.body.appendChild(s)"><\/script>`
  // Preview only: a stand-in for the publisher's page, so the panels can be seen
  // framing it and the page can be scrolled.
  const demo = preview ? `\n<div style="max-width:1280px;margin:0 auto;padding:24px 0;min-height:1600px;background:#f3f4f6;font:14px/1.5 Arial,sans-serif;color:#9ca3af;text-align:center">
  <div style="height:220px;margin:0 24px 24px;background:#e5e7eb;border-radius:8px;display:flex;align-items:center;justify-content:center">Publisher's page (1280px)</div>
  <div style="height:120px;margin:0 24px 24px;background:#e5e7eb;border-radius:8px"></div>
  <div style="height:120px;margin:0 24px 24px;background:#e5e7eb;border-radius:8px"></div>
  <div style="height:120px;margin:0 24px;background:#e5e7eb;border-radius:8px"></div>
</div>` : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="ad.size" content="width=970,height=250" />
  <title>${escapeHtml(bannerName || 'skinner')}</title>
  ${cssTag}${bg}
</head>
<body>
<script src="https://cdn.flashtalking.com/frameworks/js/api/2/10/html5API.js"><\/script>
${top}${demo}
${rest}
<script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js"><\/script>
<script>
  var tl;
  var ktStops = [];
  var ktStopFired = {};
  function ktMarkStopsUpTo(t) { ktStops.forEach(function(sp) { ktStopFired[sp] = sp <= t; }); }
  function ktLoopTime(t) { return tl.totalTime() - tl.time() + t; }
  // Called by the skinner runtime once the panels are laid out.
  window.ktSkinnerAd = function () {
${adJS}
    ${animJS}
  };
<\/script>
${jsTag}
</body>
</html>`
}

function runtimeHrefs(skinner) {
  const base = String(skinner.cdnBase || '').trim().replace(/\/+$/, '')
  // No CDN URL: buildPage inlines the runtime.
  return base ? { cssHref: `${base}/${RUNTIME_CSS_FILE}`, jsHref: `${base}/${RUNTIME_JS_FILE}` } : {}
}

function currentSkinnerState(state) {
  return { skinner: state.skinner, surfaces: allSurfaces(state) }
}

export function buildSkinnerPreviewHtml(state, { bannerName } = {}) {
  const { skinner, surfaces } = currentSkinnerState(state)
  return buildPage({ skinner, surfaces, bannerName, animDuration: state.animDuration, animLoop: state.animLoop, preview: true })
}

export async function buildSkinnerZipBlob(state, { bannerName } = {}) {
  const { skinner, surfaces } = currentSkinnerState(state)
  const zip = new JSZip()
  // Images become files. Two different images may share a filename (one per panel),
  // so names are made unique; identical images share one file.
  const byData = new Map()
  const used = new Set()
  let n = 0
  const surfacesOut = {}
  for (const d of activeDefs(skinner)) {
    const surf = surfaces[d.key] || { elements: [], groups: [] }
    const elements = surf.elements.map((el) => {
      if (el.type !== 'image' || !el.src?.startsWith('data:')) return el
      const m = el.src.match(/^data:([^;]+);base64,(.+)$/)
      if (!m) return el
      let filename = byData.get(el.src)
      if (!filename) {
        const ext = (m[1].split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*/, '')
        const base = String(el.filename || `img_${n++}.${ext}`).replace(/[^\w.-]/g, '_')
        filename = base
        let i = 2
        while (used.has(filename)) filename = base.replace(/(\.[^.]+)?$/, `_${i++}$1`)
        used.add(filename)
        byData.set(el.src, filename)
        zip.file(filename, m[2], { base64: true })
      }
      return { ...el, src: filename }
    })
    surfacesOut[d.key] = { ...surf, elements }
  }
  const html = buildPage({
    skinner, surfaces: surfacesOut, bannerName,
    animDuration: state.animDuration, animLoop: state.animLoop, preview: false, ...runtimeHrefs(skinner),
  })
  const allEls = Object.values(surfacesOut).flatMap((s) => s.elements)
  const clickTagCount = skinnerClickTagCount(skinner, surfacesOut)
  zip.file('index.html', html)
  zip.file('manifest.js', buildManifestJS({ canvasWidth: 970, canvasHeight: 250, elements: allEls, customManifest: JSON.stringify({ clickTagCount }) }))
  // Always shipped, so the ZIP works on its own and has the files to upload to the CDN.
  zip.file(RUNTIME_JS_FILE, SKINNER_RUNTIME_JS)
  zip.file(RUNTIME_CSS_FILE, SKINNER_RUNTIME_CSS)
  return zip.generateAsync({ type: 'blob' })
}

export async function exportSkinnerZip(state, { bannerName } = {}) {
  const blob = await buildSkinnerZipBlob(state, { bannerName })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${bannerName || 'skinner'}.zip`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// Runtime files on their own, for uploading to the CDN.
export function downloadSkinnerRuntime() {
  for (const [name, body, type] of [[RUNTIME_JS_FILE, SKINNER_RUNTIME_JS, 'text/javascript'], [RUNTIME_CSS_FILE, SKINNER_RUNTIME_CSS, 'text/css']]) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([body], { type }))
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
}
