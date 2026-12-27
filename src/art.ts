import type { Frame } from './model'

export type Ctx = CanvasRenderingContext2D
export function canvas(width: number, height: number) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}
export function box(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient,
  stroke?: string,
) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = 1.5
    c.stroke()
  }
}
export function dot(c: Ctx, x: number, y: number, r: number, color: string) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = color
  c.fill()
}
export function label(
  c: Ctx,
  text: string,
  x: number,
  y: number,
  size: number,
  color = '#20202a',
  weight = 500,
  align: CanvasTextAlign = 'left',
) {
  c.font = weight + ' ' + size + 'px Inter, sans-serif'
  c.fillStyle = color
  c.textAlign = align
  c.textBaseline = 'middle'
  c.fillText(text, x, y)
}
const colors: Record<Exclude<Frame['palette'], 'Custom'>, string[]> = {
  Iris: ['#251088', '#5d4dff', '#bb89ff', '#ffbea4', '#ed63ae', '#842bf3', '#230561'],
  Ember: ['#80252b', '#fc5239', '#ff9c4c', '#ffefd6', '#ff8580', '#de2353', '#640835'],
  Lagoon: ['#022442', '#015296', '#1cbde7', '#a8ffeb', '#48cad3', '#007293', '#062340'],
  Aurora: ['#073136', '#138d7f', '#8feb8c', '#f0fdb9', '#44e2c3', '#2081a9', '#382363'],
  Rose: ['#8f276c', '#ef6da0', '#ffbfb6', '#fceccb', '#ffabd9', '#ce7bc5', '#8b63d7'],
  Dusk: ['#161133', '#382793', '#806def', '#ffaea0', '#f8593a', '#922d52', '#261136'],
  Sand: ['#b99874', '#ebc6a4', '#f7e3d3', '#fff6eb', '#f9dbb4', '#e4b590', '#b48175'],
  Ink: ['#0c0d12', '#1d2027', '#393c46', '#59616e', '#272a34', '#1d1f25', '#07080a'],
  Ice: ['#808cb4', '#b2bee5', '#cde9fd', '#fff', '#e2e8ff', '#a0baf9', '#7188be'],
}
// A deterministic stack of folded ribbons. Draw once per size/palette, never per movie frame.
export function backdrop(c: Ctx, name: Frame['palette'], color: string) {
  if (name === 'Custom') {
    c.fillStyle = color
    c.fillRect(0, 0, c.canvas.width, c.canvas.height)
    return
  }
  c.save()
  c.scale(c.canvas.width / 1200, c.canvas.height / 800)
  const tint = colors[name]
  function gradient(x: number, y: number, u: number, v: number, stops: number[]) {
    const g = c.createLinearGradient(x, y, u, v)
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), tint[s]))
    return g
  }
  c.fillStyle = gradient(0, 0, 980, 630, [0, 1, 2, 3, 4])
  c.fillRect(0, 0, 1200, 800)
  function ribbon(d: string, fill: CanvasGradient, alpha = 1) {
    c.globalAlpha = alpha
    c.fillStyle = fill
    c.fill(new Path2D(d + ' L1400 900 L-100 900 Z'))
  }
  ribbon('M-100 710 C110 290 419 220 608 -100 L1400 -100', gradient(60, 450, 430, -90, [1, 2, 1, 2]), 0.62)
  ribbon(
    'M-100 545 C182 261 305 584 684 95 Q830 -88 1400 -70',
    gradient(160, 370, 810, -65, [0, 1, 2, 3]),
    0.85,
  )
  ribbon('M-100 790 C271 127 514 924 906 60 Q963 -58 1400 -50', gradient(0, 690, 980, 0, [1, 2, 3, 4, 3]))
  ribbon('M-100 920 C182 415 360 800 888 287 Q1043 137 1400 95', gradient(682, 230, 863, 736, [3, 4, 5, 0]))
  ribbon('M-100 720 C328 1032 693 244 1400 260', gradient(115, 645, 1150, 370, [4, 5, 1, 5, 2]), 0.88)
  ribbon('M-100 940 C419 920 755 386 1400 383', gradient(796, 465, 977, 790, [2, 1, 0, 6]))
  ribbon('M-100 1030 C637 925 835 553 1400 520', gradient(1062, 562, 1126, 806, [1, 0, 6]), 0.85)
  c.restore()
  if (c.canvas.width < 300) return
  // Fine fixed grain avoids moving noise between frames.
  const tile = canvas(159, 151),
    pen = tile.getContext('2d')!,
    img = pen.createImageData(tile.width, tile.height)
  let seed = 17
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647
    img.data[i] = img.data[i + 1] = img.data[i + 2] = seed % 256
    img.data[i + 3] = 14
  }
  pen.putImageData(img, 0, 0)
  c.fillStyle = c.createPattern(tile, 'repeat')!
  c.fillRect(0, 0, c.canvas.width, c.canvas.height)
}
