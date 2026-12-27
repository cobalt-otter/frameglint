import { backdrop, box, canvas, dot, type Ctx } from './art'
import { active, camera, layout, toScreen, type Effect, type Project } from './model'

function subtitle(c: Ctx, e: Extract<Effect, { kind: 'caption' }>) {
  const { width: w, height: h } = c.canvas,
    size = (Math.min(w, h) * e.size) / 100
  c.font = '630 ' + size + 'px Inter, sans-serif'
  const lines: string[] = []
  for (const paragraph of e.text.split('\n')) {
    let line = ''
    for (const word of paragraph.trim().split(/(\s+)/)) {
      if (c.measureText(line + word).width > w * 0.85 && line) {
        lines.push(line.trim())
        line = ''
      }
      for (const char of word) {
        if (c.measureText(line + char).width > w * 0.85) {
          lines.push(line.trim())
          line = ''
        }
        line += char
      }
    }
    lines.push(line.trim())
  }
  const width = Math.max(...lines.map((l) => c.measureText(l).width)) + size * 1.2
  const height = (lines.length * 1.28 + 0.6) * size
  const scale = Math.min(1, (h * 0.89) / height)
  const center =
    e.position === 'Top'
      ? h * 0.05 + (height * scale) / 2
      : e.position === 'Center'
        ? h / 2
        : h * 0.95 - (height * scale) / 2
  c.save()
  c.translate(w / 2, center)
  c.scale(scale, scale)
  box(
    c,
    -width / 2,
    -height / 2,
    width,
    height,
    size * 0.36,
    { Dark: '#101017f2', Light: '#ffffff', Lime: '#c1fb72' }[e.style],
  )
  c.fillStyle = e.style === 'Dark' ? 'white' : '#17181a'
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  lines.forEach((line, i) => c.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.28))
  c.restore()
}
export function renderer(target: HTMLCanvasElement) {
  const c = target.getContext('2d', { alpha: false })!,
    base = canvas(1, 1),
    safe = canvas(1, 1)
  let key = ''
  return (p: Project, f: number, src: HTMLCanvasElement | OffscreenCanvas) => {
    const { width, height } = target
    const { frame } = p,
      rect = layout(frame, width, height, src.width / src.height)
    const { x, y, w, h, bar } = rect
    const r = Math.min(w / 2, (h + bar) / 2, (frame.radius * w) / 1000)
    const nextKey = JSON.stringify([width, height, frame, w, h])
    if (nextKey !== key) {
      base.width = width
      base.height = height
      const b = base.getContext('2d')!
      backdrop(b, frame.palette, frame.color)
      b.save()
      b.shadowBlur = w * 0.055
      b.shadowOffsetY = w * 0.024
      b.shadowColor = 'rgba(10,4,28,' + frame.shadow / 100 + ')'
      box(b, x, y - bar, w, h + bar, r, frame.chrome === 'Light' ? '#f2f2f6' : '#24252c')
      b.restore()
      if (bar)
        ['#ff615a', '#ffbd43', '#2dcc55'].forEach((color, i) =>
          dot(b, x + bar * (0.53 + i * 0.44), y - bar / 2, bar * 0.136, color),
        )
      key = nextKey
    }
    c.drawImage(base, 0, 0)
    const view = camera(p.effects, f)
    c.save()
    c.beginPath()
    c.roundRect(x, y - bar, w, h + bar, r)
    c.clip()
    c.beginPath()
    c.rect(x, y, w, h)
    c.clip()
    c.imageSmoothingQuality = 'high'
    const masks = p.effects.filter(
      (e): e is Extract<Effect, { kind: 'redact' }> => e.kind === 'redact' && active(e, f),
    )
    // Remove covered pixels at native resolution before any resampling can mix
    // them into neighboring pixels. Never modify the decoder's pooled canvas.
    if (masks.length) {
      if (safe.width !== src.width || safe.height !== src.height) {
        safe.width = src.width
        safe.height = src.height
      }
      const clean = safe.getContext('2d', { alpha: false })!
      clean.drawImage(src, 0, 0)
      clean.fillStyle = '#101115'
      for (const mask of masks) {
        const x1 = Math.floor(mask.x * src.width),
          y1 = Math.floor(mask.y * src.height)
        const x2 = Math.ceil((mask.x + mask.w) * src.width),
          y2 = Math.ceil((mask.y + mask.h) * src.height)
        clean.fillRect(x1, y1, x2 - x1, y2 - y1)
      }
    }
    c.drawImage(
      masks.length ? safe : src,
      x - view.x * w * view.scale,
      y - view.y * h * view.scale,
      w * view.scale,
      h * view.scale,
    )
    // Masks are the last source-space pass, sharing the exact camera and decoded frame.
    // Round outward and overdraw to cover filtered edges even at fractional positions.
    for (const e of masks) {
      const a = toScreen(e, rect, view),
        b = toScreen({ x: e.x + e.w, y: e.y + e.h }, rect, view)
      const l = Math.floor(a.x) - 2,
        t = Math.floor(a.y) - 2
      c.fillStyle = '#101115'
      c.fillRect(l, t, Math.ceil(b.x) + 2 - l, Math.ceil(b.y) + 2 - t)
    }
    c.restore()
    const caption = p.effects.findLast((e) => e.kind === 'caption' && active(e, f))
    if (caption?.kind === 'caption' && caption.text.trim()) subtitle(c, caption)
  }
}
