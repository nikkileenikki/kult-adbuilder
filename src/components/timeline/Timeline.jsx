import React, { useRef, useState, useCallback, useEffect, useMemo } from 'react'
import gsap from 'gsap'
import { addAnimationToTimeline, repeatInfo } from '../../utils/animationSpec.js'
import { restoreSplitText } from '../../utils/textSplit.js'
import { useCanvasStore } from '../../store/canvasStore.js'
import { useHistoryStore } from '../../store/historyStore.js'
import { useUiStore } from '../../store/uiStore.js'
import { layerLabel } from '../../utils/layerLabel.js'

const BASE_PX_PER_SEC = 80

export default function Timeline() {
  const {
    elements, groups, selectedId, setSelected, deleteElement, duplicateElement, toggleVisibility,
    reorderElements, updateElement, createGroup: createGroupInStore, deleteGroup: deleteGroupInStore,
    toggleGroupCollapsed, animDuration: duration, animLoop: loop, setAnimDuration: setDuration, setAnimLoop: setLoop,
    animStopPoints: stopPoints, addAnimStopPoint, updateAnimStopPoint, removeAnimStopPoint,
  } = useCanvasStore()
  const { saveState } = useHistoryStore()
  const { openModal, animClipboard, setAnimClipboard } = useUiStore()
  const [playing, setPlaying] = useState(false)
  const [playhead, setPlayhead] = useState(0)
  const [timeZoom, setTimeZoom] = useState(1)          // 0.5x … 4x
  const [collapsed, setCollapsed] = useState(false)
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [selectedStopPoint, setSelectedStopPoint] = useState(null)
  // Time a dragged animation bar is currently snapped to, drawn as a guide line.
  const [snapGuide, setSnapGuide] = useState(null)
  const tlRef = useRef(null)
  const rafRef = useRef(null)
  const scrubTlRef = useRef(null)
  const playheadRef = useRef(0)
  const completedRef = useRef(false)
  const rowDragIdx = useRef(null)
  const trackScrollRef = useRef(null)
  const rulerScrollRef = useRef(null)
  const rulerAreaRef = useRef(null)

  const PX_PER_SEC = BASE_PX_PER_SEC * timeZoom
  const totalWidth = duration * PX_PER_SEC + 120

  const sorted = [...elements].sort((a, b) => b.zIndex - a.zIndex)

  const rulerStep = timeZoom >= 2 ? 0.25 : timeZoom >= 1 ? 0.5 : 1
  const rulerMarks = Array.from({ length: Math.floor(duration / rulerStep) + 1 }, (_, i) => i * rulerStep)

  // Sync ruler scroll with track scroll
  const onTrackScroll = (e) => {
    if (rulerScrollRef.current) rulerScrollRef.current.scrollLeft = e.target.scrollLeft
  }

  // Playhead RAF
  const tickPlayhead = useCallback(() => {
    if (!tlRef.current) return
    const t = tlRef.current.time()
    playheadRef.current = t
    setPlayhead(t)
    rafRef.current = requestAnimationFrame(tickPlayhead)
  }, [])

  // ── Clear only GSAP-managed properties (never touches React inline styles) ───
  const clearGsapProps = useCallback(() => {
    elements.forEach((el) => {
      const dom = document.getElementById(el.id)
      if (dom) {
        // Text reveals split the text into letter/word spans; put the real text back.
        restoreSplitText(dom)
        gsap.killTweensOf(dom)
        // Every property any animation type can touch (see animationSpec.js) — one left
        // out here stays stuck on the canvas after Stop: clipPath (wipe), filter (blur).
        gsap.set(dom, { clearProps: 'x,y,scale,rotation,opacity,visibility,transformOrigin,clipPath,filter' })
      }
    })
  }, [elements])

  // ── Build GSAP timeline from element animations ───────────────────────────
  // `seekTo` (optional): where this tl should start, e.g. resuming from a scrub
  // position — handled here rather than by the caller seeking afterward, so stop
  // points behind it can be pre-marked "already fired" before the seek happens (see
  // the onUpdate watcher below for why that ordering matters).
  const buildTl = useCallback(({ seekTo, ...opts } = {}) => {
    const tl = gsap.timeline({ defaults: { overwrite: 'auto' }, ...opts })
    elements.forEach((el) => {
      const dom = document.getElementById(el.id)
      if (!dom) return
      // animationSpec.js defines every type once, for both this preview and the exported
      // banner (exportBanner.js), so what plays here is exactly what the real ad does.
      ;(el.animations || []).forEach((anim) => addAnimationToTimeline(tl, dom, anim, el))
    })
    // A GSAP timeline's own duration is just the end of its last real tween — once
    // every animation has finished, tl is already "over," and a seek/pause past that
    // point silently clamps back to wherever it actually ends. A zero-duration anchor
    // at `duration` (the banner's configured total) extends tl's own length to match,
    // with no visible effect, so stop points/scrubbing past the last real animation
    // still work — mirrors the identical fix in exportBanner.js's buildAnimationJS.
    if (duration > 0) tl.to({}, { duration: 0 }, duration)
    // Mirrors the exported banner's stop-point watcher (see buildAnimationJS in
    // exportBanner.js) so pressing Play in the editor previews the same auto-pause
    // behavior, instead of only showing up once the banner is exported. Uses the same
    // onUpdate + pre-marked-fired approach as the export, for the same reason: GSAP's
    // built-in tl.addPause() doesn't coexist with a manual, non-suppressed seek (the
    // resume-from-scrub-position seek below used to pass suppressEvents=false) — it
    // could fire immediately and silently re-pause a timeline that had just started,
    // which is exactly what made Play look "stuck" after rearranging an animation
    // left the scrub position sitting past a stop point.
    const validStops = stopPoints.filter((sp) => sp > 0 && sp < duration)
    const stopFired = {}
    if (seekTo != null) validStops.forEach((sp) => { stopFired[sp] = sp <= seekTo })
    if (validStops.length) {
      tl.eventCallback('onUpdate', () => {
        const t = tl.time()
        for (let i = 0; i < validStops.length; i++) {
          const sp = validStops[i]
          // Pause at sp within the loop that's playing: pause(sp) alone is measured from
          // the start of all loops, so on loop 2 it jumped back into loop 1 and the
          // banner never finished its loops. Same as pause(sp) when it doesn't loop.
          if (t >= sp && !stopFired[sp]) { stopFired[sp] = true; tl.pause(tl.totalTime() - t + sp); break }
        }
      })
      // Each loop is a fresh play-through, so its stop points pause it again —
      // mirrors the onRepeat reset in exportBanner.js's buildAnimationJS.
      tl.eventCallback('onRepeat', () => { validStops.forEach((sp) => { stopFired[sp] = false }) })
    }
    // suppressEvents left at its default (true) — pre-marking stopFired above already
    // handles correctness, and suppressing here means this programmatic resume-seek
    // can't double-fire the watcher on top of that. Suppression only affects
    // callbacks, not the actual visual render, so the scrub position still updates.
    if (seekTo != null && seekTo > 0) tl.seek(seekTo)
    return tl
  }, [elements, stopPoints, duration])

  // Everything a dragged bar's edges can snap to. Each animation contributes its start
  // and end — the end of its whole span, repeats and gaps included — keyed by
  // element:index so the bar being dragged can ignore its own edges.
  const snapTimes = useMemo(() => {
    const out = [{ t: 0 }, { t: duration }, { t: playhead }, ...stopPoints.map((t) => ({ t }))]
    elements.forEach((el) => (el.animations || []).forEach((a, i) => {
      const start = Number(a.startTime) || 0
      const key = `${el.id}:${i}`
      out.push({ t: start, key }, { t: start + repeatInfo(a).span, key })
    }))
    return out
  }, [elements, duration, playhead, stopPoints])

  // ── Copy / paste animations between layers ─────────────────────────────────
  const copyAnimations = (el) => {
    setAnimClipboard({ anims: (el.animations || []).map((a) => ({ ...a })), fromName: layerLabel(el) })
  }
  // Pasted animations keep their timing and settings and are added after the target's
  // own. Combined groups get fresh batch ids: reusing the source's would merge them
  // with any group already on the target carrying the same id.
  const pasteAnimations = (el) => {
    if (!animClipboard) return
    saveState()
    const fresh = {}
    const stamp = Date.now()
    const pasted = animClipboard.anims.map((a, i) => {
      if (!a.batchId) return { ...a }
      fresh[a.batchId] = fresh[a.batchId] || `batch_${stamp}_${i}`
      return { ...a, batchId: fresh[a.batchId] }
    })
    updateElement(el.id, { animations: [...(el.animations || []), ...pasted] })
  }

  // ── Play / Stop ─────────────────────────────────────────────────────────────
  const play = useCallback(() => {
    if (tlRef.current) { tlRef.current.kill(); tlRef.current = null }
    if (scrubTlRef.current) { scrubTlRef.current.kill(); scrubTlRef.current = null }
    cancelAnimationFrame(rafRef.current)
    clearGsapProps()

    // After natural completion, always restart from 0; otherwise resume from scrub position
    const startAt = completedRef.current ? 0 : playheadRef.current
    completedRef.current = false

    const tl = buildTl({
      repeat: loop - 1,
      seekTo: startAt,
      onComplete: () => {
        cancelAnimationFrame(rafRef.current)
        // Pause at end so GSAP keeps owning DOM properties (prevents React re-render from reverting)
        if (tlRef.current) tlRef.current.pause(tlRef.current.totalDuration())
        completedRef.current = true
        setPlaying(false)
      },
    })

    tlRef.current = tl
    setPlaying(true)
    rafRef.current = requestAnimationFrame(tickPlayhead)
  }, [elements, loop, tickPlayhead, buildTl, clearGsapProps])

  const stop = useCallback(() => {
    if (tlRef.current) { tlRef.current.kill(); tlRef.current = null }
    if (scrubTlRef.current) { scrubTlRef.current.kill(); scrubTlRef.current = null }
    cancelAnimationFrame(rafRef.current)
    clearGsapProps()
    setPlaying(false)
    completedRef.current = false
    playheadRef.current = 0
    setPlayhead(0)
  }, [clearGsapProps])

  // ── Ruler scrub ──────────────────────────────────────────────────────────────
  const onRulerMouseDown = useCallback((e) => {
    e.preventDefault()
    setSelectedStopPoint(null)
    const el = rulerAreaRef.current
    if (!el) return
    const getTime = (clientX) => {
      const rect = el.getBoundingClientRect()
      const scrollLeft = rulerScrollRef.current?.scrollLeft || 0
      const x = clientX - rect.left + scrollLeft
      return Math.max(0, Math.min(duration, x / PX_PER_SEC))
    }
    const seekTo = (clientX) => {
      const t = getTime(clientX)
      playheadRef.current = t
      setPlayhead(t)
      if (tlRef.current) {
        tlRef.current.seek(t)
      } else {
        // Build a paused scrub timeline if not already playing
        if (!scrubTlRef.current) {
          scrubTlRef.current = buildTl({ paused: true })
        }
        scrubTlRef.current.seek(t)
      }
    }
    seekTo(e.clientX)
    const onMove = (mv) => seekTo(mv.clientX)
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [duration, PX_PER_SEC, elements, buildTl])

  // ── Stopping-point pin select + drag ─────────────────────────────────────────
  // Selecting a pin (click, or the start of a drag) is what Delete/Backspace acts on
  // — see the keydown handler below. `current` tracks the pin's live value across a
  // drag so each move updates the *just-moved-to* position rather than the stale
  // value captured at mousedown.
  const onStopPinMouseDown = useCallback((e, value) => {
    e.preventDefault()
    e.stopPropagation() // don't also trigger onRulerMouseDown's playhead scrub
    setSelectedStopPoint(value)
    const el = rulerAreaRef.current
    if (!el) return
    let current = value
    const dragTo = (clientX) => {
      const rect = el.getBoundingClientRect()
      const scrollLeft = rulerScrollRef.current?.scrollLeft || 0
      const x = clientX - rect.left + scrollLeft
      const t = Math.max(0, Math.min(duration, Math.round((x / PX_PER_SEC) * 10) / 10))
      if (t === current) return
      updateAnimStopPoint(current, t)
      current = t
      setSelectedStopPoint(t)
    }
    const onMove = (mv) => dragTo(mv.clientX)
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [duration, PX_PER_SEC, updateAnimStopPoint])

  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])

  // ── Spacebar play/stop ───────────────────────────────────────────────────────
  useEffect(() => {
    const handler = (e) => {
      if (e.code !== 'Space') return
      const active = document.activeElement
      // Excludes contentEditable too — the canvas text editor is a contentEditable
      // <div> (tagName "DIV"), which the tag-name-only check let straight through,
      // so pressing Space while editing text toggled timeline play/stop and
      // swallowed the keystroke instead of typing a space.
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(active?.tagName) || active?.isContentEditable) return
      e.preventDefault()
      if (playing) stop(); else play()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [playing, play, stop])

  // ── Delete/Backspace removes the selected stopping-point pin ────────────────
  useEffect(() => {
    const handler = (e) => {
      if (selectedStopPoint == null) return
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      const active = document.activeElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(active?.tagName) || active?.isContentEditable) return
      e.preventDefault()
      removeAnimStopPoint(selectedStopPoint)
      setSelectedStopPoint(null)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [selectedStopPoint, removeAnimStopPoint])

  // ── Groups ──────────────────────────────────────────────────────────────────
  // Persisted in canvasStore (group list + each element's own folderId) rather than
  // component state, so groups survive a refresh and can be targeted from elsewhere
  // (e.g. the hover-effect / video time-cue "target group" pickers).
  const createGroup = () => { saveState(); createGroupInStore() }
  const deleteGroup = (id) => { saveState(); deleteGroupInStore(id) }
  const toggleGroup = (id) => toggleGroupCollapsed(id)

  // ── Row drag ────────────────────────────────────────────────────────────────
  // rowDragIdx holds either an element id, or a group marker ('group:<id>') when
  // dragging a group header to reorder groups relative to each other.
  const onRowDragStart = (e, elId) => { rowDragIdx.current = elId; e.dataTransfer.effectAllowed = 'move' }
  const onGroupDragStart = (e, groupId) => { rowDragIdx.current = `group:${groupId}`; e.dataTransfer.effectAllowed = 'move' }
  const onRowDragOver = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }

  // Drop an element onto another element row: reorders (via zIndex, matching the
  // displayed order); if a plain element was dragged, it also adopts the drop target's
  // group membership, so dropping next to an ungrouped element pulls it out of its
  // group and dropping next to a grouped element joins that group — arranging order
  // and grouping in one motion. If a whole group was dragged, it moves as one block to
  // that position, interleaving with individual layers, and its members keep their
  // group membership unchanged.
  const onRowDrop = (e, toElId) => {
    e.preventDefault()
    const from = rowDragIdx.current
    rowDragIdx.current = null
    if (!from || from === toElId) return
    const toEl = elements.find((el) => el.id === toElId)
    if (!toEl) return
    saveState()
    reorderElements(from, toElId)
    if (!from.startsWith('group:')) updateElement(from, { folderId: toEl.folderId ?? null })
  }

  // Drop on a group header: a dragged element joins that group (appended, no specific
  // position within it); a dragged group moves as a block to that position instead.
  const onGroupDrop = (e, groupId) => {
    e.preventDefault()
    const from = rowDragIdx.current
    rowDragIdx.current = null
    if (!from) return
    saveState()
    if (from.startsWith('group:')) {
      if (from !== `group:${groupId}`) reorderElements(from, `group:${groupId}`)
    } else {
      updateElement(from, { folderId: groupId })
    }
  }

  const onDelete = (id) => { saveState(); deleteElement(id) }
  const onDuplicate = (id) => { saveState(); duplicateElement(id) }

  const startRename = (el) => { setRenamingId(el.id); setRenameValue(el.name || layerLabel(el)) }
  const commitRename = () => {
    if (renamingId) {
      const trimmed = renameValue.trim()
      saveState()
      updateElement(renamingId, { name: trimmed || null })
    }
    setRenamingId(null)
  }

  const playheadLeft = playhead * PX_PER_SEC

  // Build rows in actual stacking order: a group is one block (positioned by its own
  // zIndex — independent of its members' so an *empty* group still sorts/drags
  // correctly) interleaved with individual ungrouped elements, so a group can sit
  // anywhere in the stack, not pinned above or below everything else — matching how
  // reorderElements treats them (see canvasStore.js's buildBlocks).
  const rows = []
  const groupedIds = new Set(elements.filter((el) => el.folderId && groups.some((g) => g.id === el.folderId)).map((el) => el.id))
  const blockItems = [
    ...sorted.filter((el) => !groupedIds.has(el.id)).map((el) => ({ kind: 'element', el, sortZ: el.zIndex || 0 })),
    ...groups.map((grp) => ({ kind: 'group', grp, members: sorted.filter((el) => el.folderId === grp.id), sortZ: grp.zIndex ?? 0 })),
  ].sort((a, b) => b.sortZ - a.sortZ)

  blockItems.forEach((item) => {
    if (item.kind === 'element') {
      rows.push({ type: 'element', el: item.el, idx: sorted.indexOf(item.el), inGroup: false })
      return
    }
    rows.push({ type: 'group', grp: item.grp })
    if (!item.grp.collapsed) {
      item.members.forEach((el) => {
        rows.push({ type: 'element', el, idx: sorted.indexOf(el), inGroup: true })
      })
    }
  })

  return (
    <div className="flex-shrink-0 bg-gray-800 border-t border-gray-700">
      {/* ── Collapsed mini-bar ─────────────────────────────────────────────── */}
      {collapsed ? (
        <div className="flex items-center gap-3 px-3 py-2">
          <button onClick={() => setCollapsed(false)} title="Expand timeline"
            className="flex items-center gap-1.5 text-purple-400 hover:text-purple-300 text-xs font-semibold">
            <i className="fa-solid fa-film" style={{ fontSize: 13 }} />
            <span>Animation Timeline</span>
          </button>
          <div className="flex-1 h-1.5 bg-gray-700 rounded-full overflow-hidden mx-2 cursor-col-resize relative" onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const t = Math.max(0, Math.min(duration, ((e.clientX - rect.left) / rect.width) * duration))
            playheadRef.current = t; setPlayhead(t)
            if (scrubTlRef.current) { scrubTlRef.current.seek(t) }
            else { scrubTlRef.current = buildTl({ paused: true }); scrubTlRef.current.seek(t) }
          }}>
            <div className="h-full bg-purple-500/40 rounded-full" style={{ width: `${(playhead / duration) * 100}%` }} />
            <div className="absolute top-0 bottom-0 w-0.5 bg-yellow-400" style={{ left: `${(playhead / duration) * 100}%` }} />
          </div>
          <span className="text-xs text-gray-500 tabular-nums w-10 text-right">{playhead.toFixed(1)}s</span>
          <button
            onClick={playing ? stop : play}
            className={`flex items-center gap-1 text-white px-3 py-1 rounded text-xs ${playing ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'}`}
          >
            {playing
              ? <><i className="fa-solid fa-stop" style={{ fontSize: 10 }} /> Stop</>
              : <><i className="fa-solid fa-play" style={{ fontSize: 10 }} /> Play</>}
          </button>
          <button onClick={() => setCollapsed(false)} title="Expand timeline" aria-label="Expand timeline"
            className="w-7 h-7 flex items-center justify-center rounded bg-gray-700 hover:bg-gray-600 text-gray-300 hover:text-white">
            <i className="fa-solid fa-chevron-up" style={{ fontSize: 11 }} />
          </button>
        </div>
      ) : (
        <div className="p-3">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-base font-semibold flex items-center gap-2 text-white">
              <i className="fa-solid fa-film text-purple-400" style={{ fontSize: 15 }} />
              Animation Timeline
            </h3>
            <div className="flex items-center gap-2">
              {/* Timeline zoom */}
              <div className="flex items-center gap-1 bg-gray-900 rounded px-2 py-1">
                <label className="text-xs text-gray-400">Timeline:</label>
                <button onClick={() => setTimeZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))} className="text-gray-400 hover:text-white px-1" title="Zoom out timeline">
                  <i className="fa-solid fa-magnifying-glass-minus" style={{ fontSize: 12 }} />
                </button>
                <span className="text-xs text-gray-300 w-8 text-center">{Math.round(timeZoom * 100)}%</span>
                <button onClick={() => setTimeZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))} className="text-gray-400 hover:text-white px-1" title="Zoom in timeline">
                  <i className="fa-solid fa-magnifying-glass-plus" style={{ fontSize: 12 }} />
                </button>
              </div>
              {/* Stopping points — plays from 0, auto-pauses at each in turn (see
                  buildTl's tl.addPause per point and the mirrored export in
                  exportBanner.js), and resumes via an invisible layer's "Resume
                  Timeline" action. Click a pin on the ruler to select it, then press
                  Delete/Backspace to remove it — the "+" here just adds another one at
                  the current playhead. */}
              <div className="flex items-center gap-1 bg-gray-900 rounded px-2 py-1">
                <label className="text-xs text-gray-400">Stop Points:</label>
                <span className="text-xs text-gray-300 w-4 text-center tabular-nums">{stopPoints.length}</span>
                <button onClick={() => addAnimStopPoint(playhead)} className="text-gray-400 hover:text-white px-1" title="Add a stopping point at the current playhead">
                  <i className="fa-solid fa-flag" style={{ fontSize: 12 }} />
                </button>
              </div>
              <div className="flex items-center gap-1 bg-gray-900 rounded px-2 py-1">
                <label className="text-xs text-gray-400">Duration:</label>
                <input type="number" value={duration} step={0.5} min={1} max={30}
                  onChange={(e) => setDuration(Number(e.target.value))}
                  className="bg-gray-700 rounded px-2 py-0.5 text-sm w-14 text-white" />
              </div>
              <div className="flex items-center gap-1 bg-gray-900 rounded px-2 py-1">
                <label className="text-xs text-gray-400">Loop:</label>
                <input type="number" value={loop} min={1} max={999}
                  onChange={(e) => setLoop(Number(e.target.value))}
                  className="bg-gray-700 rounded px-2 py-0.5 text-sm w-14 text-white" />
                <AdLengthWarning duration={duration} loops={loop} />
              </div>
              <button
                onClick={playing ? stop : play}
                className={`flex items-center gap-1 text-white px-3 py-1 rounded text-sm ${playing ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'}`}
              >
                {playing ? <><i className="fa-solid fa-stop" style={{ fontSize: 11 }} /> Stop</> : <><i className="fa-solid fa-play" style={{ fontSize: 11 }} /> Play</>}
              </button>
              <button onClick={() => setCollapsed(true)} title="Collapse timeline" aria-label="Collapse timeline"
                className="w-7 h-7 flex items-center justify-center rounded bg-gray-700 hover:bg-gray-600 text-gray-300 hover:text-white">
                <i className="fa-solid fa-chevron-down" style={{ fontSize: 11 }} />
              </button>
            </div>
          </div>

          {/* Timeline container */}
          <div className="bg-gray-900 rounded-lg overflow-hidden" style={{ height: 215 }}>
        {/* Ruler row */}
        <div className="flex border-b border-gray-700 bg-gray-900" style={{ position: 'sticky', top: 0, zIndex: 10 }}>
          <div className="flex items-center justify-between px-2 py-1 bg-gray-800 border-r border-gray-700 shrink-0" style={{ width: 250 }}>
            <span className="text-xs text-gray-400 font-semibold">LAYER</span>
            <button title="Create Group" onClick={createGroup} className="text-gray-600 hover:text-yellow-300 px-1 rounded">
              <i className="fa-solid fa-folder-plus" style={{ fontSize: 13 }} />
            </button>
          </div>
          <div ref={rulerScrollRef} className="flex-1 overflow-hidden relative h-8">
            <div
              ref={rulerAreaRef}
              onMouseDown={onRulerMouseDown}
              className="relative h-full cursor-col-resize select-none"
              style={{ width: totalWidth, minWidth: '100%' }}
            >
              {rulerMarks.map((t) => (
                <div key={t} className="absolute top-0 bottom-0" style={{ left: t * PX_PER_SEC }}>
                  <div className="absolute top-0 bottom-0 w-px bg-gray-700" />
                  <span className="absolute top-0.5 text-gray-400 select-none" style={{ fontSize: 10, left: 3 }}>{t}s</span>
                </div>
              ))}
              {/* Always-visible playhead pin */}
              <div className="absolute top-0 bottom-0 z-20 pointer-events-none" style={{ left: playheadLeft }}>
                <div className="absolute top-0 bottom-0 w-0.5 bg-yellow-400" />
                <div className="absolute" style={{ top: 0, left: -5, width: 11, height: 10, background: '#facc15', clipPath: 'polygon(50% 100%, 0% 0%, 100% 0%)', transform: 'rotate(180deg)' }} />
              </div>
              {/* Stopping-point pins — each draggable independently of the playhead
                  scrub (stopPropagation keeps onRulerMouseDown from also firing). Flags
                  are bottom-anchored (playhead's is top-anchored) so they stay visually
                  and physically separate from it even at the same time position, and
                  each wrapper carries a real hit-area width (position:absolute children
                  don't contribute to their parent's box, so without this a pin had an
                  effectively zero-width, near-impossible-to-grab target) — wider than
                  the visible flag so it's easy to grab precisely. Click selects (for
                  Delete/Backspace, see the keydown handler above) — a selected pin gets
                  a white ring so it's clear which one a keypress will remove. */}
              {stopPoints.map((sp) => (
                <div
                  key={sp}
                  className="absolute top-0 bottom-0 z-30 cursor-ew-resize"
                  style={{ left: sp * PX_PER_SEC - 9, width: 18 }}
                  onMouseDown={(e) => onStopPinMouseDown(e, sp)}
                  title={`Stopping point: ${sp.toFixed(1)}s (click to select, drag to move, Delete/Backspace to remove)`}
                >
                  <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-red-500 -translate-x-1/2" />
                  <div
                    className="absolute"
                    style={{
                      bottom: 0, left: 4, width: 11, height: 10, background: '#ef4444',
                      clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)',
                      outline: selectedStopPoint === sp ? '2px solid white' : 'none',
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Tracks */}
        <div ref={trackScrollRef} onScroll={onTrackScroll}
          style={{ maxHeight: 178, minHeight: 178, overflowY: 'auto', overflowX: 'auto' }}>
          {rows.length === 0 && (
            <div className="flex items-center justify-center text-gray-500 text-sm" style={{ height: 178 }}>
              Add elements and animations to see timeline
            </div>
          )}
          {rows.map((row, rowIdx) => {
            if (row.type === 'group') {
              const { grp } = row
              return (
                <div key={grp.id}
                  draggable
                  onDragStart={(e) => onGroupDragStart(e, grp.id)}
                  onDragOver={onRowDragOver}
                  onDrop={(e) => onGroupDrop(e, grp.id)}
                  className="flex border-b border-gray-700 bg-yellow-900/20"
                  style={{ minHeight: 32, minWidth: totalWidth + 250, userSelect: 'none' }}>
                  <div className="flex items-center gap-1 px-2 bg-yellow-900/30 border-r border-gray-700 shrink-0 sticky left-0 z-10"
                    style={{ width: 250 }}>
                    <button onClick={() => toggleGroup(grp.id)} className="flex items-center gap-1 flex-1 min-w-0 cursor-pointer">
                      {grp.collapsed ? <i className="fa-solid fa-chevron-right text-yellow-400 shrink-0" style={{ fontSize: 12 }} /> : <i className="fa-solid fa-chevron-down text-yellow-400 shrink-0" style={{ fontSize: 12 }} />}
                      <span className="flex-1 text-xs text-yellow-300 font-semibold truncate text-left">{grp.name}</span>
                    </button>
                    <TrackBtn title="Delete Group" onClick={() => deleteGroup(grp.id)} danger>
                      <i className="fa-solid fa-trash" style={{ fontSize: 13 }} />
                    </TrackBtn>
                  </div>
                  <div className="flex-1 relative" style={{ background: 'rgb(17,24,39)', minWidth: totalWidth }}>
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <span className="text-xs text-yellow-900/60">drop layers here</span>
                    </div>
                  </div>
                </div>
              )
            }

            const { el, idx, inGroup } = row
            const animBatches = getAnimBatches(el.animations)
            const maxBatchRow = animBatches.reduce((m, b) => Math.max(m, b.row), 0)
            const trackH = Math.max(38, (maxBatchRow + 1) * 30 + 8)
            return (
              <div
                key={el.id}
                draggable
                onDragStart={(e) => onRowDragStart(e, el.id)}
                onDragOver={onRowDragOver}
                onDrop={(e) => { e.stopPropagation(); onRowDrop(e, el.id) }}
                className="flex border-b border-gray-700"
                style={{ minHeight: trackH, userSelect: 'none', minWidth: totalWidth + 250 }}
              >
                <div
                  onClick={() => setSelected(el.id)}
                  className={`flex items-center gap-1 px-1 cursor-pointer border-r border-gray-700 transition-colors shrink-0 sticky left-0 z-10 ${
                    selectedId === el.id ? 'bg-blue-500/20 border-r-blue-500' : 'bg-gray-800 hover:bg-blue-500/10'
                  } ${!el.visible ? 'opacity-50' : ''}`}
                  style={{ width: 250, paddingLeft: inGroup ? 20 : 4, minHeight: trackH }}
                >
                  <i className="fa-solid fa-grip-vertical text-gray-500 cursor-grab shrink-0" style={{ fontSize: 12 }} />
                  {renamingId === el.id ? (
                    <input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename()
                        else if (e.key === 'Escape') setRenamingId(null)
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="flex-1 min-w-0 bg-gray-900 text-gray-100 text-xs rounded px-1 py-0.5 border border-blue-500 focus:outline-none"
                    />
                  ) : (
                    <span
                      className="flex-1 truncate text-gray-200 text-xs"
                      onDoubleClick={(e) => { e.stopPropagation(); startRename(el) }}
                      title="Double-click to rename"
                    >
                      {layerLabel(el)}
                    </span>
                  )}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <TrackBtn title={el.visible ? 'Hide' : 'Show'} onClick={(e) => { e.stopPropagation(); toggleVisibility(el.id) }}>
                      <i className={`fa-solid ${el.visible ? 'fa-eye' : 'fa-eye-slash'}`} style={{ fontSize: 13 }} />
                    </TrackBtn>
                    <TrackBtn title="Add Animation" onClick={(e) => { e.stopPropagation(); setSelected(el.id); openModal('animation') }}>
                      <i className="fa-solid fa-wand-magic-sparkles" style={{ fontSize: 13 }} />
                    </TrackBtn>
                    {(el.animations || []).length > 0 && (
                      <TrackBtn title="Copy this layer's animations" onClick={(e) => { e.stopPropagation(); copyAnimations(el) }}>
                        <i className="fa-solid fa-clipboard" style={{ fontSize: 12 }} />
                      </TrackBtn>
                    )}
                    {animClipboard && (
                      <TrackBtn title={`Paste ${animClipboard.anims.length} animation${animClipboard.anims.length > 1 ? 's' : ''} from "${animClipboard.fromName}"`}
                        onClick={(e) => { e.stopPropagation(); pasteAnimations(el) }}>
                        <i className="fa-solid fa-paste" style={{ fontSize: 12 }} />
                      </TrackBtn>
                    )}
                    <TrackBtn title="Duplicate" onClick={(e) => { e.stopPropagation(); onDuplicate(el.id) }}>
                      <i className="fa-solid fa-copy" style={{ fontSize: 13 }} />
                    </TrackBtn>
                    <TrackBtn title="Delete" onClick={(e) => { e.stopPropagation(); onDelete(el.id) }} danger>
                      <i className="fa-solid fa-trash" style={{ fontSize: 13 }} />
                    </TrackBtn>
                  </div>
                </div>

                <div className="relative" style={{ minWidth: totalWidth, flexGrow: 1, background: 'rgb(17,24,39)', minHeight: trackH }}>
                  <div className="absolute top-0 bottom-0 w-0.5 bg-yellow-400 z-20 pointer-events-none" style={{ left: playheadLeft }} />
                  {snapGuide != null && (
                    <div className="absolute top-0 bottom-0 w-px bg-sky-400 z-20 pointer-events-none" style={{ left: snapGuide * PX_PER_SEC }} />
                  )}
                  {animBatches.map((batch) => (
                    <DraggableAnimBlock
                      key={batch.indices.join('-')}
                      batch={batch}
                      row={batch.row}
                      elementId={el.id}
                      duration={duration}
                      pxPerSec={PX_PER_SEC}
                      onUpdateTiming={({ startTime: st, duration: dur }) => {
                        const anims = [...(el.animations || [])]
                        batch.indices.forEach((i) => { anims[i] = { ...anims[i], startTime: st, duration: dur } })
                        updateElement(el.id, { animations: anims })
                      }}
                      snapTimes={snapTimes}
                      onSnapGuide={setSnapGuide}
                      onDelete={() => {
                        const remove = new Set(batch.indices)
                        updateElement(el.id, { animations: (el.animations || []).filter((_, i) => !remove.has(i)) })
                      }}
                    />
                  ))}
                </div>
              </div>
            )
          })}
          </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Group animations by batchId, then assign non-overlapping rows ────────────
function getAnimBatches(animations) {
  const batches = []
  const batchMap = {}
  ;(animations || []).forEach((anim, idx) => {
    if (anim.batchId) {
      if (!batchMap[anim.batchId]) {
        batchMap[anim.batchId] = { batchId: anim.batchId, anims: [], indices: [] }
        batches.push(batchMap[anim.batchId])
      }
      batchMap[anim.batchId].anims.push(anim)
      batchMap[anim.batchId].indices.push(idx)
    } else {
      batches.push({ batchId: null, anims: [anim], indices: [idx] })
    }
  })
  // Greedy row assignment: find lowest row where block doesn't overlap
  const rowEnds = []
  return batches.map((batch) => {
    const start = batch.anims[0].startTime || 0
    const end = start + (batch.anims[0].duration || 1)
    let row = rowEnds.findIndex((rowEnd) => rowEnd <= start)
    if (row === -1) row = rowEnds.length
    rowEnds[row] = end
    return { ...batch, row }
  })
}

// ── Draggable animation block ────────────────────────────────────────────────
function DraggableAnimBlock({ batch, elementId, onUpdateTiming, onDelete, duration: totalDuration, pxPerSec, row = 0, snapTimes = [], onSnapGuide = () => {} }) {
  const { openModal } = useUiStore()
  const anim = batch.anims[0]
  const isBatch = batch.anims.length > 1
  // A custom rotation reads like the presets ("rotate45", "rotate-90") so the bar
  // shows the angle, not the internal "rotateCustom" type name.
  // With repeats the bar covers every play (plus the gaps between), so its length on
  // the ruler is the time the animation really occupies; "×3" says how many plays.
  const { repeat, repeatDelay, span } = repeatInfo(anim)
  const label = batch.anims
    .map((a) => (a.type === 'rotateCustom' ? `rotate${Number.isFinite(Number(a.rotateDeg)) ? Number(a.rotateDeg) : 0}` : a.type))
    .join(' + ') + (repeat ? ` ×${repeat + 1}` : '')

  const onDoubleClick = (e) => {
    e.preventDefault(); e.stopPropagation()
    openModal('animation', {
      elementId,
      animIdx: batch.indices[0],
      anim,
      ...(isBatch ? { batchIndices: batch.indices, batchAnims: batch.anims } : {}),
    })
  }

  // Snap targets other than this bar's own edges, and the pull distance: 6px on screen,
  // so it feels the same at every timeline zoom. Hold Alt to place freely.
  const own = new Set(batch.indices.map((i) => `${elementId}:${i}`))
  const targets = snapTimes.filter((s) => !own.has(s.key)).map((s) => s.t)
  const reach = 6 / pxPerSec
  const nearest = (t) => targets.reduce((best, x) => (Math.abs(x - t) < Math.abs((best ?? Infinity) - t) ? x : best), null)

  const onBodyMouseDown = (e) => {
    e.preventDefault(); e.stopPropagation()
    const startX = e.clientX
    const origStart = anim.startTime || 0
    const origDur = anim.duration || 1
    const onMove = (mv) => {
      const raw = origStart + (mv.clientX - startX) / pxPerSec
      // Either edge may snap; whichever lands closer wins.
      let newStart = Math.round(raw * 10) / 10
      let guide = null
      if (!mv.altKey) {
        const s = nearest(raw), e2 = nearest(raw + span)
        const ds = s == null ? Infinity : Math.abs(s - raw)
        const de = e2 == null ? Infinity : Math.abs(e2 - (raw + span))
        if (Math.min(ds, de) <= reach) {
          if (ds <= de) { newStart = s; guide = s } else { newStart = e2 - span; guide = e2 }
        }
      }
      newStart = Math.max(0, Math.min(totalDuration - span, newStart))
      onSnapGuide(guide)
      onUpdateTiming({ startTime: Math.round(newStart * 100) / 100, duration: origDur })
    }
    const onUp = () => { onSnapGuide(null); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp)
  }

  const onResizeMouseDown = (e) => {
    e.preventDefault(); e.stopPropagation()
    const startX = e.clientX
    const origStart = anim.startTime || 0
    const onMove = (mv) => {
      // The handle sits at the end of the last play, so dragging it changes the length
      // of one play such that the whole span ends under the pointer.
      const plays = repeat + 1
      const gaps = repeatDelay * repeat
      const maxDur = (totalDuration - origStart - gaps) / plays
      const rawEnd = origStart + span + (mv.clientX - startX) / pxPerSec
      const snap = mv.altKey ? null : nearest(rawEnd)
      const snapped = snap != null && Math.abs(snap - rawEnd) <= reach && snap > origStart
      const wanted = ((snapped ? snap : rawEnd) - origStart - gaps) / plays
      const newDur = Math.max(0.1, Math.min(maxDur, wanted))
      onSnapGuide(snapped ? snap : null)
      // Snapped ends keep the exact target time; free drags round to 0.1s as before.
      onUpdateTiming({ startTime: origStart, duration: snapped ? Math.round(newDur * 1000) / 1000 : Math.round(newDur * 10) / 10 })
    }
    const onUp = () => { onSnapGuide(null); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp)
  }

  const left = (anim.startTime || 0) * pxPerSec
  const width = Math.max(span * pxPerSec, 30)
  const top = row * 30 + 4

  return (
    <div
      onMouseDown={onBodyMouseDown}
      onDoubleClick={onDoubleClick}
      className="absolute flex items-center rounded select-none group"
      style={{
        left, top, width, height: 26, cursor: 'move',
        background: isBatch
          ? 'linear-gradient(135deg,rgba(20,184,166,0.8),rgba(59,130,246,0.8))'
          : 'linear-gradient(135deg,rgba(139,92,246,0.8),rgba(168,85,247,0.8))',
        border: isBatch ? '1px solid rgba(20,184,166,1)' : '1px solid rgba(139,92,246,1)',
        fontSize: 10, fontWeight: 600, color: 'white', overflow: 'visible', whiteSpace: 'nowrap',
      }}
      title="Double-click to edit"
    >
      <span className="flex-1 truncate pl-2 overflow-hidden">{label}</span>
      {isBatch && (
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); openModal('animation', { addToBatch: true, batchId: batch.batchId, elementId, anim }) }}
          className="hidden group-hover:flex items-center justify-center rounded-full shrink-0"
          style={{ width: 14, height: 14, background: 'rgba(16,185,129,0.9)', fontSize: 10, marginLeft: 2 }}
          title="Add animation to group"
        >+</button>
      )}
      <button
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onDelete() }}
        className="hidden group-hover:flex items-center justify-center rounded-full mx-1 shrink-0"
        style={{ width: 14, height: 14, background: 'rgba(239,68,68,0.9)', fontSize: 9 }}
      >✕</button>
      <div
        onMouseDown={onResizeMouseDown}
        className="absolute top-0 bottom-0 flex items-center justify-center"
        style={{ right: -4, width: 8, cursor: 'ew-resize', zIndex: 10 }}
      >
        <div style={{ width: 3, height: 14, borderRadius: 2, background: 'rgba(255,255,255,0.7)' }} />
      </div>
    </div>
  )
}

function TrackBtn({ title, onClick, children, danger }) {
  return (
    <button title={title} onClick={onClick}
      className={`flex items-center justify-center rounded transition-all ${danger ? 'text-gray-500 hover:bg-red-500/20 hover:text-red-400' : 'text-blue-400 hover:bg-blue-500/20 hover:text-white'}`}
      style={{ width: 24, height: 24, background: danger ? 'transparent' : 'rgba(59,130,246,0.15)', border: 'none', flexShrink: 0 }}>
      {children}
    </button>
  )
}


// Common display-ad limits (IAB guidance, followed by Flashtalking and most networks):
// total animation of about 30 seconds and no more than 3 loops. Banners over them are
// often rejected at upload or trafficking, so this flags it where Loop and Duration are
// set — advice only, since some placements allow more.
const AD_MAX_SECONDS = 30
const AD_MAX_LOOPS = 3

function AdLengthWarning({ duration, loops }) {
  const n = Math.max(1, Math.round(Number(loops) || 1))
  const total = (Number(duration) || 0) * n
  const issues = []
  if (n > AD_MAX_LOOPS) issues.push(`${n} loops (most ad specs allow ${AD_MAX_LOOPS})`)
  if (total > AD_MAX_SECONDS) issues.push(`${Math.round(total * 10) / 10}s in total (most specs allow ${AD_MAX_SECONDS}s)`)
  if (!issues.length) return null
  return (
    <span
      title={`This banner runs ${issues.join(' and ')}. Ad networks often reject banners over these limits — check your placement's spec.`}
      className="flex items-center text-amber-400 cursor-help"
    >
      <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: 11 }} />
    </span>
  )
}
