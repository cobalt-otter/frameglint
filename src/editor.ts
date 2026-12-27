import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  active,
  clamp,
  duration,
  FPS,
  outputAt,
  remove,
  sample,
  segmentAt,
  sourceAt,
  split,
  uid,
  updateEffect,
  type Effect,
  type Kind,
  type Project,
  type Rect,
} from './model'
import { demo, type Media } from './media'

export type Panel = Kind | 'frame' | 'clip' | 'audio'
export type Modal = 'export' | 'save' | 'record' | 'help' | 'import' | null
export type Editor = ReturnType<typeof useEditor>

type History = { past: Project[]; p: Project; future: Project[]; group?: string }
export function useUnloadProtection(dirty: boolean) {
  useLayoutEffect(() => {
    if (!dirty) return
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [dirty])
}
export function useEditor() {
  const [{ p: applied, past, future }, history] = useState<History>(() => ({
    past: [],
    p: sample(),
    future: [],
  }))
  // A pointer gesture can return to its starting point. Commit its final
  // version only on release, so canceled edits do not invalidate redo.
  const [draft, setDraft] = useState<Project>()
  const p = draft ?? applied
  const [media, setMedia] = useState(demo)
  const [saved, setSaved] = useState<Project | null>(p)
  const [panel, setPanel] = useState<Panel>('frame')
  const [id, select] = useState('')
  const [frame, setFrame] = useState(0)
  const [playing, play] = useState(false)
  const [modal, setModal] = useState<Modal>(null)
  const [focusMode, focus] = useState(false)
  const [busy, setBusy] = useState('')
  const [notice, warn] = useState('')
  const [drawing, setDrawing] = useState(false)
  const [full, expand] = useState(false)
  const sound = useRef<AudioContext | null>(null)
  const total = duration(p),
    at = clamp(frame, 0, total - 1),
    src = sourceAt(p, at)
  const selected = p.effects.find((e) => e.id === id)
  const clip = p.segments.find((s) => s.id === id) ?? segmentAt(p, at)
  const dirty = saved !== p
  function seek(f: number, within = p) {
    play(false)
    setFrame(clamp(Math.round(f), 0, duration(within) - 1))
  }
  function commit(next: Project, group?: string) {
    if (next === p) return
    play(false)
    history((prev) => ({
      past: group && prev.group === group ? prev.past : [...prev.past.slice(-79), prev.p],
      p: next,
      future: [],
      group,
    }))
    setFrame((f) => clamp(f, 0, duration(next) - 1))
  }
  function finish() {
    history((s) => (s.group ? { ...s, group: undefined } : s))
  }
  function restore(redo = false) {
    const next = redo ? future[0] : past.at(-1)
    if (!next) return
    play(false)
    setFrame((f) => clamp(f, 0, duration(next) - 1))
    setDrawing(false)
    focus(false)
    history(
      redo
        ? { past: [...past, p], p: next, future: future.slice(1) }
        : { past: past.slice(0, -1), p: next, future: [p, ...future] },
    )
  }
  function open(next: Modal) {
    play(false)
    setModal(next)
    setDrawing(false)
    focus(false)
  }
  function load(next: Project, source: Media, fromProject: boolean) {
    history({ past: [], p: next, future: [] })
    setSaved(fromProject || !source.file ? next : null)
    setMedia(source)
    seek(0)
    open(null)
    setPanel('frame')
    select('')
    expand(false)
    warn(source.audioWarning ?? '')
  }
  useEffect(() => () => media.dispose(), [media])
  useUnloadProtection(dirty)
  function inspect(tab: Panel, item?: string) {
    play(false)
    setPanel(tab)
    focus(false)
    setDrawing(false)
    select(
      item ??
        (tab === 'clip'
          ? segmentAt(p, at).id
          : (p.effects.findLast((e) => e.kind === tab && active(e, src))?.id ?? '')),
    )
  }
  function jump(item: Effect) {
    const start = outputAt(p, item.start),
      end = outputAt(p, item.end)
    inspect(item.kind, item.id)
    seek(Math.floor((start + end - 1) / 2))
  }
  function edit(effect: Effect, group?: string) {
    commit(updateEffect(p, effect), group)
  }
  function add(kind: Kind, rect?: Rect) {
    if (p.effects.length >= 500) {
      warn('This project already contains 500 effects.')
      return
    }
    const span = { id: uid(), start: src, end: sourceAt(p, Math.min(total - 1, at + FPS * 3 - 1)) + 1 }
    const effect: Effect =
      kind === 'caption'
        ? { ...span, kind, text: 'Your caption', position: 'Bottom', size: 4, style: 'Dark' }
        : kind === 'zoom'
          ? { ...span, kind, scale: 2, x: rect?.x ?? 0.5, y: rect?.y ?? 0.5, ease: 15 }
          : { ...span, kind, ...(rect ?? { x: 0.32, y: 0.35, w: 0.36, h: 0.15 }) }
    commit({ ...p, effects: [...p.effects, effect] })
    inspect(kind, effect.id)
    if (kind === 'zoom') seek(Math.floor((at + outputAt(p, effect.end) - 1) / 2))
  }
  function cut() {
    const next = split(p, at)
    if (next === p) return
    commit(next)
    inspect('clip', segmentAt(next, at).id)
  }
  const removable = !!selected || (panel === 'clip' && p.segments.length > 1)
  function erase() {
    if (!removable) return
    const next = remove(p, selected?.id ?? clip.id)
    if (!selected) seek(outputAt(next, clip.start))
    commit(next)
    select('')
    setDrawing(false)
    focus(false)
    if (!selected) setPanel('frame')
  }
  function toggle() {
    if (playing) {
      play(false)
      return
    }
    if (media.audio && !p.muted) {
      sound.current ??= new AudioContext()
      void sound.current.resume()
    }
    if (at >= total - 1) setFrame(0)
    setDrawing(false)
    focus(false)
    play(true)
  }
  // Schedule each kept span from a single clock. Preview can skip display frames under load,
  // while the export path iterates every frame and never consults wall time.
  useEffect(() => {
    if (!playing) return
    const ctx = sound.current
    const withAudio = ctx && media.audio && !p.muted
    const clock = () => (withAudio ? ctx.currentTime : performance.now() / 1000)
    const started = clock()
    const nodes: AudioBufferSourceNode[] = []
    if (ctx && media.audio && withAudio) {
      let offset = 0
      for (const seg of p.segments) {
        const start = Math.max(src, seg.start),
          length = seg.end - start
        if (length <= 0) continue
        const node = ctx.createBufferSource()
        node.buffer = media.audio
        node.connect(ctx.destination)
        node.start(started + offset / FPS, start / FPS, length / FPS)
        nodes.push(node)
        offset += length
      }
    }
    let tick = 0
    function step() {
      const value = at + Math.floor((clock() - started) * FPS)
      setFrame(Math.min(total - 1, value))
      if (value >= total) play(false)
      else tick = requestAnimationFrame(step)
    }
    step()
    return () => {
      cancelAnimationFrame(tick)
      nodes.forEach((n) => {
        n.stop()
        n.disconnect()
      })
    }
  }, [playing, p, media])
  return {
    p,
    past,
    future,
    setDraft,
    dragging: !!draft,
    commit,
    finish,
    restore,
    media,
    dirty,
    setSaved,
    panel,
    id,
    inspect,
    selected,
    clip,
    modal,
    open,
    busy,
    setBusy,
    notice,
    warn,
    load,
    at,
    total,
    seek,
    src,
    playing,
    toggle,
    play,
    add,
    edit,
    erase,
    removable,
    cut,
    jump,
    drawing,
    setDrawing,
    focusMode,
    focus,
    full,
    expand,
  }
}
