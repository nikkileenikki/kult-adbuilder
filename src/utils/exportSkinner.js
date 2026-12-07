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
import { SKINNER_SURFACES, resolveAnchor, allSurfaces } from './skinner.js'

export const RUNTIME_VERSION = 'v1'
export const RUNTIME_JS_FILE = `kult-skinner-${RUNTIME_VERSION}.js`
export const RUNTIME_CSS_FILE = `kult-skinner-${RUNTIME_VERSION}.css`

// Panel ids and classes per surface.
const PANEL = {
  top: { id: 'ktTop', cls: 'kt-band kt-top kt-top-desktop' },
  ipad: { id: 'ktTopIpad', cls: 'kt-band kt-top kt-top-ipad' },
  left: { id: 'ktLeft', cls: 'kt-side kt-left' },
  right: { id: 'ktRight', cls: 'kt-side kt-right' },
  bottom: { id: 'ktBottom', cls: 'kt-band kt-bottom' },
}

export const SKINNER_RUNTIME_CSS = `/* Kult skinner runtime ${RUNTIME_VERSION} — shared by every skinner; see exportSkinner.js */
html{background:var(--kt-page-bg,transparent)}
body{margin:0;padding:0 var(--kt-pad,0px);min-height:100vh;position:relative;box-sizing:border-box}
.kt-panel{position:relative;overflow:hidden;opacity:0;cursor:pointer}
.kt-stage{position:absolute;left:0;top:0;transform-origin:0 0}
.kt-band{width:100%;max-width:1280px;margin:0 auto;height:250px;z-index:10}
.kt-top-ipad{display:none}
@media only screen and (max-width:1024px){.kt-top-desktop{display:none}.kt-top-ipad{display:block}}
.kt-side{position:fixed;top:0;height:100%;width:var(--kt-side-w,0px);z-index:40}
.kt-left{left:var(--kt-side-margin,0px)}
.kt-right{right:var(--kt-side-margin,0px)}
.kt-no-sides .kt-side{display:none}
.kt-bottom{position:absolute;left:0;right:0;bottom:0}
@media only screen and (max-height:250px){.kt-bottom{display:none}}
`

// Layout: the publisher's content is 1280 wide and centred; each side panel takes the
// space beside it (hidden below 150px, at most 600px, hugging the content when wider).
// Every panel's stage is its design scaled to the panel's width; a side stage is also
// stretched to the panel's height, so layers anchored to its middle or bottom follow it.
export const SKINNER_RUNTIME_JS = `/* Kult skinner runtime ${RUNTIME_VERSION} — shared by every skinner; see exportSkinner.js */
(function () {
  var CONTENT_W = 1280, MIN_SIDE = 150, MAX_SIDE = 600;
  function layout() {
    var root = document.documentElement;
    var vw = window.innerWidth;
    var pw = Math.max(0, Math.floor((vw - CONTENT_W) / 2));
    if (pw < MIN_SIDE) pw = 0;
    root.style.setProperty('--kt-pad', pw + 'px');
    root.style.setProperty('--kt-side-w', Math.min(pw, MAX_SIDE) + 'px');
    root.style.setProperty('--kt-side-margin', Math.max(0, pw - MAX_SIDE) + 'px');
    document.body.classList.toggle('kt-no-sides', pw === 0);
    var stages = document.querySelectorAll('.kt-stage');
    for (var i = 0; i < stages.length; i++) {
      var st = stages[i], panel = st.parentNode;
      var w = +st.getAttribute('data-w'), h = +st.getAttribute('data-h');
      var pwid = panel.clientWidth, phei = panel.clientHeight;
      if (!pwid || !w) continue;
      var s = pwid / w;
      if (st.getAttribute('data-kind') === 'side') {
        st.style.height = (phei / s) + 'px';
        st.style.transform = 'scale(' + s + ')';
      } else {
        st.style.height = h + 'px';
        st.style.transform = 'translate(0px,' + ((phei - h * s) / 2) + 'px) scale(' + s + ')';
      }
    }
  }
  function clicks() {
    var panels = document.querySelectorAll('.kt-panel[data-click]');
    for (var i = 0; i < panels.length; i++) {
      (function (p) {
        p.addEventListener('click', function (e) {
          // A clickthrough layer inside the panel fires its own click tag.
          if (e.target.closest && e.target.closest('.clickTag')) return;
          var n = +p.getAttribute('data-click') || 1;
          if (window.myFT && myFT.clickTag) myFT.clickTag(n);
          else console.log('clickTag ' + n);
        });
      })(panels[i]);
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
    clicks();
    entrance();
    if (typeof window.ktSkinnerAd === 'function') window.ktSkinnerAd();
  }
  window.addEventListener('resize', layout);
  if (document.readyState === 'complete') init(); else window.addEventListener('load', init);
})();
`

const reEscape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// One surface's layers as HTML. Side layers get their anchor: each element's inline
// style from exportBanner always starts "position:absolute;left:Xpx;top:Ypx;" (other
// attributes, like an image's src/alt, may sit between its id and its style), and only
// that top is rewritten — to a distance from the bottom, or from the middle, of the
// stage. A layer whose markup doesn't match is reported rather than silently left
// pinned to the top.
export function surfaceHTML(def, surface) {
  const sorted = [...(surface.elements || [])].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0))
  let html = buildElementsHTML(sorted, surface.groups || [])
  if (def.kind === 'side') {
    sorted.forEach((el) => {
      if (!el.visible) return
      const anchor = resolveAnchor(el, def.h)
      if (anchor === 'top') return
      const re = new RegExp(`(id="${reEscape(el.id)}"[^>]*?style="position:absolute;left:${reEscape(el.x)}px;)top:${reEscape(el.y)}px;`)
      const pos = anchor === 'bottom'
        ? `top:auto;bottom:${def.h - (Number(el.y) + Number(el.height))}px;`
        : ((o) => `top:calc(50% ${o < 0 ? "-" : "+"} ${Math.abs(o)}px);`)(Number(el.y) - def.h / 2)
      if (!re.test(html)) throw new Error(`Couldn't pin layer ${el.id} on the ${def.label} panel to its ${anchor}.`)
      html = html.replace(re, (_, head) => head + pos)
    })
  }
  return html
}

// The surfaces that make up the skinner, in page order.
function activeDefs(skinner) {
  return SKINNER_SURFACES.filter((d) => !d.optional || (d.key === 'bottom' && skinner.hasBottom))
}

function buildPage({ skinner, surfaces, bannerName, animDuration, animLoop, preview, cssHref, jsHref }) {
  const defs = activeDefs(skinner)
  const all = defs.flatMap((d) => surfaces[d.key]?.elements || [])
  const allSorted = [...all].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0))
  const clickTags = skinner.clickTags || {}

  const panels = defs.map((d) => {
    const p = PANEL[d.key]
    const n = Math.max(1, Math.round(Number(clickTags[d.key]) || 1))
    return `<div class="kt-panel ${p.cls}" id="${p.id}" data-click="${n}">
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
  const cssTag = preview ? `<style>\n${SKINNER_RUNTIME_CSS}\n</style>` : `<link rel="stylesheet" href="${escapeHtml(cssHref)}" />`
  const jsTag = preview ? `<script>\n${SKINNER_RUNTIME_JS}\n<\/script>` : `<script src="${escapeHtml(jsHref)}"><\/script>`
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
  return base
    ? { cssHref: `${base}/${RUNTIME_CSS_FILE}`, jsHref: `${base}/${RUNTIME_JS_FILE}` }
    : { cssHref: RUNTIME_CSS_FILE, jsHref: RUNTIME_JS_FILE }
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
  const clickTagCount = Math.max(1, ...activeDefs(skinner).map((d) => Math.round(Number(skinner.clickTags?.[d.key]) || 1)),
    ...allEls.filter((e) => e.visible && e.type === 'clickthrough').map((e) => e.clickIndex || 1))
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
