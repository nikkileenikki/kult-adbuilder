// Splits a text layer into words and letters so a text reveal can animate them one by
// one. Used live by the editor's timeline preview, and written into the exported banner
// as source (exportBanner.js embeds `splitText.toString()`), so both run this exact
// code. That's why it is written to be completely self-contained: no imports, no
// references to anything else in this module, plain ES5 — it must still work once
// it's been minified and pasted into another document.
//
// Only the text nodes themselves are replaced, each by one <span> holding its words
// (and spaces, kept as plain text so line breaking and pre-wrap newlines are
// unchanged). Text layers lay out as a flex column, so wrapping each text node in a
// single span keeps it a single flex item, exactly where the text was.
//
// Words are plain inline spans until a word reveal asks for them: moving a word needs
// it to be inline-block, which would otherwise stop an underline drawing across it, so
// the underline is copied onto each word in that case. Letters are always plain inline
// spans (letter reveals only fade them, which needs no layout change).
export function splitText(root, mode) {
  var s = root.__ktSplit
  if (!s) {
    s = { words: [], chars: [], swaps: [], inlineBlock: false }
    var texts = []
    var walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */)
    var node
    while ((node = walker.nextNode())) {
      if (/\S/.test(node.nodeValue) && !(node.parentNode && node.parentNode.closest && node.parentNode.closest('[data-kt-nosplit]'))) texts.push(node)
    }
    var seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
    for (var i = 0; i < texts.length; i++) {
      var t = texts[i]
      var box = document.createElement('span')
      box.setAttribute('data-kt-split', '')
      var parts = t.nodeValue.split(/(\s+)/)
      for (var j = 0; j < parts.length; j++) {
        var p = parts[j]
        if (!p) continue
        if (!/\S/.test(p)) { box.appendChild(document.createTextNode(p)); continue }
        var w = document.createElement('span')
        // Grapheme clusters, so an emoji or accented letter stays one letter.
        var letters = seg ? Array.from(seg.segment(p), function (x) { return x.segment }) : Array.from(p)
        for (var k = 0; k < letters.length; k++) {
          var c = document.createElement('span')
          c.textContent = letters[k]
          w.appendChild(c)
          s.chars.push(c)
        }
        box.appendChild(w)
        s.words.push(w)
      }
      var deco = t.parentNode ? getComputedStyle(t.parentNode) : null
      s.swaps.push({ text: t, box: box, deco: deco && deco.textDecorationLine !== 'none' ? deco.textDecoration : '' })
      t.parentNode.replaceChild(box, t)
    }
    root.__ktSplit = s
  }
  if (mode === 'words' && !s.inlineBlock) {
    s.inlineBlock = true
    for (var m = 0; m < s.swaps.length; m++) {
      // The spaces between words sit in the wrapper span; underline it too, or the
      // line breaks at every space.
      if (s.swaps[m].deco) s.swaps[m].box.style.textDecoration = s.swaps[m].deco
      var words = s.swaps[m].box.children
      for (var n = 0; n < words.length; n++) {
        words[n].style.display = 'inline-block'
        if (s.swaps[m].deco) words[n].style.textDecoration = s.swaps[m].deco
      }
    }
  }
  return mode === 'words' ? s.words : s.chars
}

// Puts the original text nodes back (editor only). The canvas's text is rendered by
// React, which keeps a reference to that exact node — restoring the node itself,
// rather than rebuilding equal text, keeps React's view of the page true.
export function restoreSplitText(root) {
  var s = root && root.__ktSplit
  if (!s) return
  for (var i = 0; i < s.swaps.length; i++) {
    var sw = s.swaps[i]
    if (sw.box.parentNode) sw.box.parentNode.replaceChild(sw.text, sw.box)
  }
  delete root.__ktSplit
}
