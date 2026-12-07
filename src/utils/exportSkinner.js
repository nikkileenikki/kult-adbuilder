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
  buildElementsHTML, buildAnimationJS, buildClickTagJS, buildTrackingJS, buildHoverEffectJS,
  buildVideoCueJS, buildManifestJS, escapeHtml,
} from './exportBanner.js'
import { resolveAnchor, resolveStretchX, isFixedWidth, allSurfaces, surfaceFit, skinnerClickTagCount, activeSurfaceDefs, IPAD_OF } from './skinner.js'

export const RUNTIME_VERSION = 'v7'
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
.kt-side{position:fixed;top:0;height:100%;width:var(--kt-side-w,0px);z-index:40}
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
// Every stage is its design scaled into its panel:
//  - bands, and side panels in "pin" mode, are scaled to the panel's width and their
//    stage stretched to the panel's height, so layers pinned to the middle, bottom or
//    full height follow it (a band narrower than its design gets taller in design px);
//  - side panels in "height" mode scale the whole design to the screen height, and the
//    stage takes the panel's width: layers are kept against the page's edge by the
//    export (see surfaceHTML), and layers stretched horizontally fill the panel.
// Each stage gets --kt-inv (1 / its scale) and --kt-ph (the panel's height on screen),
// which layers set to a fixed width use to undo the scale and keep their design size
// (see surfaceHTML).
// Panels have no click of their own: clicks come from clickthrough layers.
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
      var s, x = 0, y = 0;
      var mode = st.getAttribute('data-fit');
      if (mode !== 'height') {
        s = pwid / w;
        st.style.height = (phei / s) + 'px';
      } else {
        s = phei / h;
        st.style.height = h + 'px';
        st.style.width = (pwid / s) + 'px';
      }
      st.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
      st.style.setProperty('--kt-inv', String(1 / s));
      st.style.setProperty('--kt-ph', phei + 'px');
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
  function init() {
    layout();
    entrance();
    if (typeof window.ktSkinnerAd === 'function') window.ktSkinnerAd();
  }
  window.addEventListener('resize', layout);
  if (document.readyState === 'complete') init(); else window.addEventListener('load', init);
})();
`

const reEscape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// One surface's layers as HTML, each laid out in its panel:
//  - vertically (bands, and side panels in "pin" mode), pinned to the stage's top,
//    middle or bottom, or stretched to its height (see resolveAnchor);
//  - horizontally, stretched to the stage's width when asked (see resolveStretchX), and
//    on a left side panel in "height" mode kept to the stage's right edge — the page
//    side — instead of its left (the stage is then as wide as the panel, not the design);
//  - a layer set to a fixed width (isFixedWidth) is scaled by the stage's --kt-inv about
//    its own centre, so it shows at its design size whatever the panel's scale. Its
//    distances are measured on screen from the panel's centre (top/bottom panels) or
//    the page's edge (side panels) and from the pinned top, middle or bottom, so a
//    narrower panel crops it rather than shrinking it.
// Each element's inline style from exportBanner starts
// "position:absolute;left:Xpx;top:Ypx;width:Wpx;height:Hpx;" (other attributes, like an
// image's src/alt, may sit between its id and its style); that geometry is rewritten.
// A layer whose markup doesn't match is reported rather than silently left in place.
export function surfaceHTML(def, surface, fit = 'pin') {
  const pins = def.kind === 'band' || fit !== 'height'
  // A left side panel whose stage isn't its design width keeps layers to its right
  // edge, the page side.
  const hugRight = def.key === 'left' && fit === 'height'
  const all = surface.elements || []
  const ctx = { w: def.w, elements: all }
  const vOf = (el) => (pins ? resolveAnchor(el, def.h, ctx) : 'top')
  // A stretched image covers its box rather than distorting.
  const prepared = all.map((el) => (el.type === 'image' && (vOf(el) === 'stretch' || resolveStretchX(el, def.h, ctx)) && (el.objectFit || 'fill') === 'fill' ? { ...el, objectFit: 'cover' } : el))
  const sorted = [...prepared].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0))
  let html = buildElementsHTML(sorted, surface.groups || [])
  sorted.forEach((el) => {
    if (!el.visible) return
    const v = vOf(el)
    const sx = resolveStretchX(el, def.h, ctx)
    const fixed = isFixedWidth(el)
    if (v === 'top' && !sx && !hugRight && !fixed) return
    const x = Number(el.x) || 0, y = Number(el.y) || 0
    const w = Number(el.width) || 0, h = Number(el.height) || 0
    const right = def.w - (x + w), below = def.h - (y + h)
    const re = new RegExp(`(id="${reEscape(el.id)}"[^>]*?style=")position:absolute;left:${reEscape(el.x)}px;top:${reEscape(el.y)}px;width:${reEscape(el.width)}px;height:${reEscape(el.height)}px;`)
    if (!re.test(html)) throw new Error(`Couldn't lay out layer ${el.id} on the ${def.label} panel.`)
    if (fixed) {
      html = html.replace(re, (_, head) => `${head}position:absolute;${fixedGeometry(def, v, { x, y, w, h, right, below })}`)
      return
    }
    const horiz = sx
      ? `left:${x}px;width:calc(100% - ${x + right}px);`
      : hugRight ? `left:auto;right:${right}px;width:${w}px;` : `left:${x}px;width:${w}px;`
    const o = y - def.h / 2
    const vert = {
      top: `top:${y}px;height:${h}px;`,
      bottom: `top:auto;bottom:${below}px;height:${h}px;`,
      middle: `top:calc(50% ${o < 0 ? '-' : '+'} ${Math.abs(o)}px);height:${h}px;`,
      stretch: `top:${y}px;height:calc(100% - ${y + below}px);`,
    }[v]
    html = html.replace(re, (_, head) => `${head}position:absolute;${horiz}${vert}`)
  })
  return html
}

// A fixed-width layer's geometry. The box keeps its design size and is scaled by
// --kt-inv about its centre (the CSS "scale" property, separate from the transform
// that rotation and animations use), so on screen it is exactly its design size. Each
// offset is where its centre must sit in stage px: the on-screen distance times
// --kt-inv, less half the box (the scale is about the centre). Horizontally it is
// measured from the panel's centre on a top/bottom panel, from the page's edge on a
// side panel; vertically from the pinned top, middle or bottom. Stretched to the
// panel's height, it fills the panel's on-screen height (--kt-ph) less its margins.
const n = (v) => +v.toFixed(3)
const inv = (px, half) => `calc(${n(px)}px * var(--kt-inv) - ${n(half)}px)`
function fixedGeometry(def, v, { x, y, w, h, right, below }) {
  const horiz = def.kind === 'band'
    ? `left:calc(50% + ${n(x + w / 2 - def.w / 2)}px * var(--kt-inv) - ${n(w / 2)}px);width:${w}px;`
    : def.key === 'left'
      ? `left:auto;right:${inv(right + w / 2, w / 2)};width:${w}px;`
      : `left:${inv(x + w / 2, w / 2)};width:${w}px;`
  const o = y + h / 2 - def.h / 2
  const vert = {
    top: `top:${inv(y + h / 2, h / 2)};height:${h}px;`,
    bottom: `top:auto;bottom:${inv(below + h / 2, h / 2)};height:${h}px;`,
    middle: `top:calc(50% + ${n(o)}px * var(--kt-inv) - ${n(h / 2)}px);height:${h}px;`,
    stretch: `top:calc(${y}px * var(--kt-inv) + (var(--kt-ph, ${def.h}px) - ${y + below}px) * (var(--kt-inv) - 1) / 2);height:calc(var(--kt-ph, ${def.h}px) - ${y + below}px);`,
  }[v]
  return `${horiz}${vert}scale:var(--kt-inv);`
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
    const fit = ` data-fit="${surfaceFit(skinner, d)}"`
    return `<div class="kt-panel ${panelClass(d.key, defs)}" id="${p.id}">
  <div class="kt-stage" data-w="${d.w}" data-h="${d.h}" data-kind="${d.kind}"${fit} style="width:${d.w}px;height:${d.h}px">
    ${surfaceHTML(d, surfaces[d.key] || {}, surfaceFit(skinner, d))}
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
