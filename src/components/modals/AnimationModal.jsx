import React, { useState } from 'react'
import { useCanvasStore } from '../../store/canvasStore.js'
import { useHistoryStore } from '../../store/historyStore.js'
import { useUiStore } from '../../store/uiStore.js'
import { Modal } from './AddTextModal.jsx'
import { layerLabel } from '../../utils/layerLabel.js'
import { keyframeSteps } from '../../utils/animationSpec.js'

// Grouped by what each suits. "Out" eases decelerate into place, which suits elements
// arriving; "in" eases accelerate away, which suits exits (fade/slide/scale out) — the
// list used to offer only "out" eases. All are GSAP core eases, no plugin needed.
const EASE_GROUPS = [
  { label: 'Ease out — arriving', eases: ['power1.out','power2.out','power3.out','sine.out','expo.out','circ.out','back.out','elastic.out','bounce.out'] },
  { label: 'Ease in — leaving',   eases: ['power1.in','power2.in','power3.in','sine.in','expo.in','circ.in','back.in'] },
  { label: 'Ease in-out — moving across', eases: ['power1.inOut','power2.inOut','sine.inOut','expo.inOut','circ.inOut','back.inOut'] },
  { label: 'Constant speed',      eases: ['linear'] },
]

const TRANSFORM_ORIGINS = [
  { value: 'center center', label: 'Center' },
  { value: 'top left',      label: 'Top Left' },
  { value: 'top center',    label: 'Top Center' },
  { value: 'top right',     label: 'Top Right' },
  { value: 'center left',   label: 'Center Left' },
  { value: 'center right',  label: 'Center Right' },
  { value: 'bottom left',   label: 'Bottom Left' },
  { value: 'bottom center', label: 'Bottom Center' },
  { value: 'bottom right',  label: 'Bottom Right' },
]

const ANIM_GROUPS = [
  { label: 'Fade', options: [
    { value: 'fadeIn', label: 'Fade In' },
    { value: 'fadeOut', label: 'Fade Out' },
  ]},
  { label: 'Slide In', options: [
    { value: 'slideLeft', label: 'From Left' },
    { value: 'slideRight', label: 'From Right' },
    { value: 'slideUp', label: 'From Top' },
    { value: 'slideDown', label: 'From Bottom' },
  ]},
  { label: 'Slide Out', options: [
    { value: 'slideToLeft', label: 'To Left' },
    { value: 'slideToRight', label: 'To Right' },
    { value: 'slideToUp', label: 'To Top' },
    { value: 'slideToDown', label: 'To Bottom' },
  ]},
  { label: 'Scale', options: [
    { value: 'scaleFrom', label: 'Scale From' },
    { value: 'scaleTo',   label: 'Scale To' },
  ]},
  { label: 'Rotate', options: [
    { value: 'rotate90',  label: '90°' },
    { value: 'rotate180', label: '180°' },
    { value: 'rotate270', label: '270°' },
    { value: 'rotate360', label: '360°' },
    { value: 'rotateCustom', label: 'Custom' },
  ]},
  { label: 'Wipe In', options: [
    { value: 'wipeLeft',  label: 'From Left' },
    { value: 'wipeRight', label: 'From Right' },
    { value: 'wipeUp',    label: 'From Top' },
    { value: 'wipeDown',  label: 'From Bottom' },
  ]},
  { label: 'Blur', options: [
    { value: 'blurIn', label: 'Blur In' },
  ]},
  { label: 'Attention', options: [
    { value: 'pulse',     label: 'Pulse' },
    { value: 'shake',     label: 'Shake' },
    { value: 'bounce',    label: 'Bounce' },
    { value: 'heartbeat', label: 'Heartbeat' },
  ]},
  { label: 'Text Reveal', textOnly: true, options: [
    { value: 'revealLetters', label: 'Letter by Letter' },
    { value: 'revealWords',   label: 'Word by Word' },
    { value: 'typewriter',    label: 'Typewriter' },
  ]},
  { label: 'Keyframes', options: [
    { value: 'keyframes', label: 'Keyframes / Motion Path' },
  ]},
]

// Text reveals split a text layer into letters/words, so they only apply to text.
const TEXT_TYPES = new Set(['revealLetters','revealWords','typewriter'])

// A starting point for a new keyframe animation: out to a point and back home.
const DEFAULT_STEPS = [
  { at: 0,   x: 0,  y: 0,   scale: 1, rotation: 0, opacity: 100 },
  { at: 50,  x: 60, y: -40, scale: 1, rotation: 0, opacity: 100 },
  { at: 100, x: 0,  y: 0,   scale: 1, rotation: 0, opacity: 100 },
]
const STEP_FIELDS = [
  { key: 'x', label: 'X', step: 10 },
  { key: 'y', label: 'Y', step: 10 },
  { key: 'scale', label: 'Scale', step: 0.1 },
  { key: 'rotation', label: 'Rot°', step: 15 },
  { key: 'opacity', label: 'Opac%', step: 10 },
]

const SLIDE_TYPES = new Set([
  'slideLeft','slideRight','slideUp','slideDown',
  'slideToLeft','slideToRight','slideToUp','slideToDown',
])
const SCALE_TYPES = new Set(['scaleFrom','scaleTo'])
const ROTATE_TYPES = new Set(['rotate90','rotate180','rotate270','rotate360','rotateCustom'])
const ATTENTION_TYPES = new Set(['pulse','shake','bounce','heartbeat'])
// Attention effects that scale, and so honour the pivot point.
const SCALING_ATTENTION = new Set(['pulse','heartbeat'])

// The keyframe step editor: one row per pose. The first step is always at 0% and the
// last at 100%; steps in between can be placed anywhere.
function KeyframeSteps({ steps, setSteps }) {
  const set = (i, key, value) => setSteps(steps.map((s, k) => (k === i ? { ...s, [key]: value } : s)))
  const addStep = () => {
    const last = steps.length - 1
    const prev = steps[last - 1]
    const at = Math.round(((Number(prev.at) || 0) + 100) / 2)
    setSteps([...steps.slice(0, last), { ...prev, at }, steps[last]])
  }
  const cell = 'w-full min-w-0 bg-gray-700 rounded px-1 py-1 text-xs text-gray-200 disabled:opacity-50'
  return (
    <div>
      <label className="text-xs text-gray-400 block mb-1">
        Keyframe Steps <span className="text-gray-500">— X/Y move from the layer's place, in px</span>
      </label>
      <div className="grid gap-1 items-center text-[10px] text-gray-500" style={{ gridTemplateColumns: '2.4rem repeat(5, minmax(0,1fr)) 1rem' }}>
        <span>At %</span>
        {STEP_FIELDS.map((f) => <span key={f.key}>{f.label}</span>)}
        <span />
        {steps.map((s, i) => {
          const fixed = i === 0 || i === steps.length - 1
          return (
            <React.Fragment key={i}>
              <input type="number" aria-label={`Step ${i + 1} time`} className={cell} min={0} max={100} step={5}
                value={fixed ? (i === 0 ? 0 : 100) : s.at} disabled={fixed}
                onChange={(e) => set(i, 'at', e.target.value)} />
              {STEP_FIELDS.map((f) => (
                <input key={f.key} type="number" aria-label={`Step ${i + 1} ${f.label}`} className={cell} step={f.step}
                  value={s[f.key]} onChange={(e) => set(i, f.key, e.target.value)} />
              ))}
              {fixed || steps.length <= 2 ? <span /> : (
                <button onClick={() => setSteps(steps.filter((_, k) => k !== i))} title="Remove this step"
                  className="text-gray-500 hover:text-red-400 text-xs leading-none">✕</button>
              )}
            </React.Fragment>
          )
        })}
      </div>
      {steps.length < 12 && (
        <button onClick={addStep} className="mt-1 text-xs text-blue-400 hover:text-blue-300">+ Add step</button>
      )}
    </div>
  )
}

export default function AnimationModal() {
  const { elements, selectedId, updateElement } = useCanvasStore()
  const { saveState } = useHistoryStore()
  const { closeModal, modalData } = useUiStore()

  const isEdit = !!modalData && !modalData?.addToBatch
  const isAddToBatch = !!modalData?.addToBatch
  const initAnim = modalData?.anim || {}

  // Batch edit: multiple animations edited together (timing/ease only)
  const isBatch = isEdit && (modalData?.batchIndices?.length ?? 0) > 1
  const batchAnims = modalData?.batchAnims || []

  // Normalise legacy type names
  const initType = initAnim.type === 'scaleIn' ? 'scaleFrom' : initAnim.type === 'scaleOut' ? 'scaleTo' : initAnim.type

  // For batch edits, find the right source anim for each param type
  const batchSlideXAnim = batchAnims.find((a) => ['slideLeft','slideRight','slideToLeft','slideToRight'].includes(a.type))
  const batchSlideYAnim = batchAnims.find((a) => ['slideUp','slideDown','slideToUp','slideToDown'].includes(a.type))
  const batchScaleAnim  = batchAnims.find((a) => SCALE_TYPES.has(a.type))
  const batchRotateAnim = batchAnims.find((a) => a.type === 'rotateCustom')
  const srcOffsetX = batchSlideXAnim ?? initAnim
  const srcOffsetY = batchSlideYAnim ?? initAnim
  const srcScale   = batchScaleAnim ?? batchAnims.find((a) => ROTATE_TYPES.has(a.type)) ?? initAnim
  const srcRotate  = batchRotateAnim ?? initAnim

  const [selected, setSelected] = useState(() => {
    if (isBatch) return new Set(batchAnims.map((a) => {
      const t = a.type
      return t === 'scaleIn' ? 'scaleFrom' : t === 'scaleOut' ? 'scaleTo' : t
    }))
    if (isAddToBatch) return new Set()
    return new Set([initType].filter(Boolean))
  })
  const legacyOff = srcOffsetX.offset ?? 400
  const [offsetX, setOffsetX] = useState(String(srcOffsetX.offsetX ?? legacyOff))
  const [offsetY, setOffsetY] = useState(String(srcOffsetY.offsetY ?? (srcOffsetY.offset ?? 400)))
  const [scaleValue, setScaleValue] = useState(String(srcScale.scaleParam ?? 0))
  const [transformOrigin, setTransformOrigin] = useState(srcScale.transformOrigin ?? 'center center')
  const [rotateDeg, setRotateDeg] = useState(String(srcRotate.rotateDeg ?? 45))
  const srcBlur = batchAnims.find((a) => a.type === 'blurIn') ?? initAnim
  const [blurPx, setBlurPx] = useState(String(srcBlur.blurPx ?? 10))
  const srcKeyframes = batchAnims.find((a) => a.type === 'keyframes') ?? initAnim
  const [steps, setSteps] = useState(() => {
    const saved = keyframeSteps(srcKeyframes.keyframes)
    return saved.length >= 2 ? saved : DEFAULT_STEPS
  })
  const [startTime, setStartTime] = useState(initAnim.startTime ?? 0)
  const [duration, setDuration] = useState(initAnim.duration ?? 1)
  const [ease, setEase] = useState(initAnim.ease ?? 'power1.out')
  // "Also apply to": only when adding (editing changes one existing animation).
  const canStagger = !isEdit && !isAddToBatch
  const otherLayers = [...elements].filter((e) => e.id !== selectedId).sort((a, b) => b.zIndex - a.zIndex)
  // The layer being animated; text reveals are only offered for text.
  const targetEl = elements.find((e) => e.id === (modalData?.elementId ?? selectedId))
  const isText = targetEl?.type === 'text'
  const groups = ANIM_GROUPS.filter((g) => !g.textOnly || isText)
  const [alsoApply, setAlsoApply] = useState(() => new Set())
  const [stagger, setStagger] = useState('0.15')
  const toggleAlso = (id) => setAlsoApply((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [repeat, setRepeat] = useState(String(initAnim.repeat ?? 0))
  const [yoyo, setYoyo] = useState(initAnim.yoyo === true)
  const [repeatDelay, setRepeatDelay] = useState(String(initAnim.repeatDelay ?? 0))
  const srcStrength = batchAnims.find((a) => ATTENTION_TYPES.has(a.type)) ?? initAnim
  const [strength, setStrength] = useState(String(srcStrength.strength ?? 1))

  const hasSlideX = [...selected].some((t) => ['slideLeft','slideRight','slideToLeft','slideToRight'].includes(t))
  const hasSlideY = [...selected].some((t) => ['slideUp','slideDown','slideToUp','slideToDown'].includes(t))
  const hasScale  = [...selected].some((t) => SCALE_TYPES.has(t))
  const hasRotate = [...selected].some((t) => ROTATE_TYPES.has(t))
  const hasBlur   = selected.has('blurIn')
  const hasAttention = [...selected].some((t) => ATTENTION_TYPES.has(t))
  const hasKeyframes = selected.has('keyframes')
  const onlyAttention = selected.size > 0 && [...selected].every((t) => ATTENTION_TYPES.has(t))
  const repeatCount = Math.max(0, Math.min(20, Math.round(Number(repeat) || 0)))
  // Scale and rotation share one pivot setting.
  const hasPivot  = hasScale || hasRotate || hasKeyframes || [...selected].some((t) => SCALING_ATTENTION.has(t))
  const hasCustomRotate = selected.has('rotateCustom')

  const toggle = (value) => {
    if (ATTENTION_TYPES.has(value) && !selected.has(value) && repeatCount === 0) setRepeat('2')
    // Keyframes travel between poses, which suits an in-out ease better than the default.
    if (value === 'keyframes' && !selected.has(value) && ease === 'power1.out') setEase('power1.inOut')
    if (isEdit && !isBatch) {
      setSelected(new Set([value]))
    } else {
      setSelected((prev) => {
        const next = new Set(prev)
        if (next.has(value)) next.delete(value); else next.add(value)
        return next
      })
    }
  }

  const onSave = () => {
    const pOffX = offsetX === '' ? 400 : Math.max(1, Number(offsetX))
    const pOffY = offsetY === '' ? 400 : Math.max(1, Number(offsetY))
    const parsedScale = scaleValue === '' ? 0 : Number(scaleValue)
    // Empty or unparseable counts as 0° (rotate back upright) rather than dropping the
    // animation. Negative values turn counter-clockwise; past 360 makes extra full turns.
    const parsedDeg = Number.isFinite(Number(rotateDeg)) && rotateDeg !== '' ? Number(rotateDeg) : 0
    // Only written when there's a repeat, so animations without one stay as they were.
    const repeatFields = repeatCount > 0
      ? { repeat: repeatCount, yoyo, repeatDelay: Math.max(0, Number(repeatDelay) || 0) }
      : { repeat: 0 }
    const parsedStrength = strength === '' || !Number.isFinite(Number(strength)) ? 1 : Math.max(0, Number(strength))
    const parsedBlur = blurPx === '' || !Number.isFinite(Number(blurPx)) ? 10 : Math.max(0, Number(blurPx))
    // The per-type settings each animation carries, in one place — every save path
    // below (add, add-to-group, edit, edit-group) spreads this, so a new parameterised
    // type only needs adding here.
    const paramsFor = (type) => {
      if (['slideLeft','slideRight','slideToLeft','slideToRight'].includes(type)) return { offsetX: pOffX }
      if (['slideUp','slideDown','slideToUp','slideToDown'].includes(type)) return { offsetY: pOffY }
      if (SCALE_TYPES.has(type)) return { scaleParam: parsedScale, transformOrigin }
      if (type === 'rotateCustom') return { rotateDeg: parsedDeg, transformOrigin }
      if (ROTATE_TYPES.has(type)) return { transformOrigin }
      if (type === 'blurIn') return { blurPx: parsedBlur }
      if (SCALING_ATTENTION.has(type)) return { strength: parsedStrength, transformOrigin }
      if (ATTENTION_TYPES.has(type)) return { strength: parsedStrength }
      if (type === 'keyframes') return { keyframes: keyframeSteps(steps), transformOrigin }
      return {}
    }

    if (isAddToBatch) {
      // Add new animations to existing combined batch
      const el = elements.find((e) => e.id === modalData.elementId)
      if (!el || !selected.size) { closeModal(); return }
      saveState()
      const newAnims = [...selected].map((type) => ({
        batchId: modalData.batchId,
        type, startTime, duration, ease, ...repeatFields,
        ...paramsFor(type),
      }))
      updateElement(modalData.elementId, { animations: [...(el.animations || []), ...newAnims] })
      closeModal()
      return
    }

    if (isBatch) {
      // Rebuild batch with potentially changed types
      const el = elements.find((e) => e.id === modalData.elementId)
      if (!el || !selected.size) { closeModal(); return }
      saveState()
      const batchId = batchAnims[0]?.batchId
      const allAnims = [...(el.animations || [])]
      // Map normalised type → existing anim data to preserve per-type params
      const existingByType = {}
      modalData.batchIndices.forEach((i) => {
        const a = allAnims[i]
        const norm = a.type === 'scaleIn' ? 'scaleFrom' : a.type === 'scaleOut' ? 'scaleTo' : a.type
        existingByType[norm] = a
      })
      const newBatchAnims = [...selected].map((type) => ({
        ...(existingByType[type] || {}),
        batchId, type, startTime, duration, ease, ...repeatFields,
        ...paramsFor(type),
      }))
      const batchIndexSet = new Set(modalData.batchIndices)
      const insertAt = Math.min(...modalData.batchIndices)
      const filteredAnims = allAnims.filter((_, i) => !batchIndexSet.has(i))
      filteredAnims.splice(insertAt, 0, ...newBatchAnims)
      updateElement(modalData.elementId, { animations: filteredAnims })
    } else if (isEdit) {
      const el = elements.find((e) => e.id === modalData.elementId)
      if (!el) { closeModal(); return }
      const type = [...selected][0] || initType
      saveState()
      const anims = [...(el.animations || [])]
      anims[modalData.animIdx] = {
        type, startTime, duration, ease, ...repeatFields,
        ...paramsFor(type),
      }
      updateElement(modalData.elementId, { animations: anims })
    } else {
      const el = elements.find((e) => e.id === selectedId)
      if (!el || !selected.size) { closeModal(); return }
      saveState()
      // The selected layer first, then any "also apply to" layers in timeline order,
      // each starting `stagger` seconds after the one before. One undo step for all.
      const staggerSec = Math.max(0, Number(stagger) || 0)
      const targets = [el, ...otherLayers.filter((o) => alsoApply.has(o.id))]
      const stamp = Date.now()
      targets.forEach((target, k) => {
        // Text reveals are skipped on the "also apply to" layers that aren't text.
        const types = [...selected].filter((type) => target.type === 'text' || !TEXT_TYPES.has(type))
        if (!types.length) return
        const batchId = types.length > 1 ? `batch_${stamp}_${k}` : undefined
        const newAnims = types.map((type) => ({
          ...(batchId ? { batchId } : {}),
          type, startTime: Math.round((startTime + k * staggerSec) * 1000) / 1000, duration, ease, ...repeatFields,
          ...paramsFor(type),
        }))
        updateElement(target.id, { animations: [...(target.animations || []), ...newAnims] })
      })
    }
    closeModal()
  }

  return (
    <Modal title={isBatch ? 'Edit Combined Animation' : isAddToBatch ? 'Add to Combined Animation' : isEdit ? 'Edit Animation' : 'Add Animation'} onClose={closeModal}>
      <div className="space-y-3 max-h-[80vh] overflow-y-auto pr-1">
        {isBatch ? (
          <div>
            <label className="text-xs text-gray-400 block mb-1">
              Animation Effects
              {selected.size > 0 && <span className="text-blue-400 ml-1">({selected.size} selected)</span>}
            </label>
            <p className="text-xs text-gray-500 mb-1">Toggle to add/remove effects from this group</p>
            <div className="space-y-2">
              {groups.map((group) => (
                <div key={group.label}>
                  <div className="text-xs text-gray-500 mb-1">{group.label}</div>
                  <div className="flex flex-wrap gap-1">
                    {group.options.map((opt) => {
                      const active = selected.has(opt.value)
                      return (
                        <button key={opt.value} onClick={() => toggle(opt.value)}
                          className={`px-2 py-1 rounded text-xs font-medium transition-colors ${active ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}>
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <label className="text-xs text-gray-400 block mb-1">
              {isEdit && !isAddToBatch ? 'Animation Type' : 'Animation Effects'}
              {(!isEdit || isAddToBatch) && selected.size > 0 && <span className="text-blue-400 ml-1">({selected.size} selected)</span>}
            </label>
            <div className="space-y-2">
              {groups.map((group) => (
                <div key={group.label}>
                  <div className="text-xs text-gray-500 mb-1">{group.label}</div>
                  <div className="flex flex-wrap gap-1">
                    {group.options.map((opt) => {
                      const active = selected.has(opt.value)
                      return (
                        <button key={opt.value} onClick={() => toggle(opt.value)}
                          className={`px-2 py-1 rounded text-xs font-medium transition-colors ${active ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}>
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          {hasSlideX && (
            <div>
              <label className="text-xs text-gray-400 block mb-1">X Offset (px)</label>
              <input type="number" value={offsetX} step={10} min={1}
                onChange={(e) => setOffsetX(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200" />
            </div>
          )}
          {hasSlideY && (
            <div>
              <label className="text-xs text-gray-400 block mb-1">Y Offset (px)</label>
              <input type="number" value={offsetY} step={10} min={1}
                onChange={(e) => setOffsetY(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200" />
            </div>
          )}
          {hasScale && (
            <div>
              <label className="text-xs text-gray-400 block mb-1">Scale Value</label>
              <input type="number" value={scaleValue} step={0.1} min={0}
                onChange={(e) => setScaleValue(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200"
                placeholder="e.g. 0 or 0.5 or 2" />
            </div>
          )}
          {hasCustomRotate && (
            <div>
              <label className="text-xs text-gray-400 block mb-1">Rotate To (°)</label>
              <input type="number" value={rotateDeg} step={15}
                onChange={(e) => setRotateDeg(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200"
                placeholder="e.g. 45, -90, 720" />
            </div>
          )}
          {hasAttention && (
            <div>
              <label className="text-xs text-gray-400 block mb-1">Strength</label>
              <input type="number" value={strength} step={0.25} min={0}
                onChange={(e) => setStrength(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200" placeholder="1 = normal, 2 = double" />
            </div>
          )}
          {hasBlur && (
            <div>
              <label className="text-xs text-gray-400 block mb-1">Blur Amount (px)</label>
              <input type="number" value={blurPx} step={1} min={0}
                onChange={(e) => setBlurPx(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200" placeholder="10" />
            </div>
          )}
          {hasPivot && (
            <div>
              <label className="text-xs text-gray-400 block mb-1">{hasScale ? 'Transform Origin' : 'Pivot Point'}</label>
              <select value={transformOrigin} onChange={(e) => setTransformOrigin(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200">
                {TRANSFORM_ORIGINS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          )}
        </div>

        {hasKeyframes && <KeyframeSteps steps={steps} setSteps={setSteps} />}

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-gray-400 block mb-1">Start Time (s)</label>
            <input type="number" value={startTime} step={0.1} min={0}
              onChange={(e) => setStartTime(Number(e.target.value))}
              className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200" />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Duration (s)</label>
            <input type="number" value={duration} step={0.1} min={0.1}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200" />
          </div>
        </div>

        <div>
          <div className="grid grid-cols-3 gap-2 mb-3 items-end">
            <div>
              <label className="text-xs text-gray-400 block mb-1" title="Extra plays after the first (up to 20)">Repeat</label>
              <input type="number" value={repeat} step={1} min={0} max={20}
                onChange={(e) => setRepeat(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200" />
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1" title="Pause between plays, in seconds">Gap (s)</label>
              <input type="number" value={repeatDelay} step={0.1} min={0} disabled={!repeatCount}
                onChange={(e) => setRepeatDelay(e.target.value)}
                className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200 disabled:opacity-40" />
            </div>
            <label className={`flex items-center gap-1.5 text-xs pb-2 ${repeatCount ? 'text-gray-300 cursor-pointer' : 'text-gray-600'}`}
              title="Play every other repeat backwards">
              <input type="checkbox" checked={yoyo} disabled={!repeatCount} onChange={(e) => setYoyo(e.target.checked)} className="accent-blue-500" />
              Yoyo
            </label>
          </div>
          <label className="text-xs text-gray-400 block mb-1">
            Easing
            {onlyAttention && <span className="text-gray-500 ml-1">— attention effects set their own motion</span>}
          </label>
          <select value={ease} onChange={(e) => setEase(e.target.value)}
            className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm text-gray-200">
            {EASE_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.eases.map((e) => <option key={e} value={e}>{e}</option>)}
              </optgroup>
            ))}
            {/* A saved ease no longer listed still shows, rather than reading as power1.out */}
            {!EASE_GROUPS.some((g) => g.eases.includes(ease)) && <option value={ease}>{ease}</option>}
          </select>
        </div>

        {canStagger && otherLayers.length > 0 && (
          <div className="border-t border-gray-700 pt-3">
            <label className="text-xs text-gray-400 block mb-1">
              Also apply to other layers
              {alsoApply.size > 0 && <span className="text-blue-400 ml-1">({alsoApply.size} selected)</span>}
            </label>
            <div className="max-h-28 overflow-y-auto rounded bg-gray-900/60 py-1">
              {otherLayers.map((o) => (
                <label key={o.id} className="flex items-center gap-2 px-2 py-0.5 text-xs text-gray-300 hover:bg-gray-700/50 cursor-pointer">
                  <input type="checkbox" checked={alsoApply.has(o.id)} onChange={() => toggleAlso(o.id)} className="accent-blue-500" />
                  <span className="truncate">{layerLabel(o)}</span>
                </label>
              ))}
            </div>
            {alsoApply.size > 0 && (
              <div className="flex items-center gap-2 mt-2">
                <label className="text-xs text-gray-400 shrink-0">Stagger (s)</label>
                <input type="number" value={stagger} step={0.05} min={0}
                  onChange={(e) => setStagger(e.target.value)}
                  className="w-20 bg-gray-700 rounded px-2 py-1 text-sm text-gray-200" />
                <span className="text-xs text-gray-500">delay between each layer, in list order</span>
              </div>
            )}
          </div>
        )}

        <button onClick={onSave}
          className="w-full py-2 bg-blue-600 hover:bg-blue-700 rounded text-sm font-medium text-white">
          {isBatch ? 'Save Changes' : isEdit ? 'Save Changes' : isAddToBatch ? `Add to Group${selected.size > 1 ? ` (${selected.size})` : ''}` : `Add Animation${selected.size > 1 ? ` (${selected.size})` : ''}`}
        </button>
      </div>
    </Modal>
  )
}
