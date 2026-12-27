import { box, canvas, dot, label, type Ctx } from './art'
import { smooth } from './model'

const purple = '#7055ed',
  gray = '#797c8a',
  line = '#e6e6ec',
  ink = '#21222d'
const nav = [
  ['Overview', 'M2 2h8v8H2z M14 2h8v8h-8z M2 14h8v8H2z M14 14h8v8h-8z'],
  ['Customers', 'M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M2 21v-2q0-5 7-5t7 5v2 M17 4q7 4 0 7M19 15q4 1 3 6'],
  ['Transactions', 'M3 7h18l-4-4M21 17H3l4 4'],
  ['Reports', 'M4 21V10 M12 21V3 M20 21v-7'],
  ['Settings', 'M2 6h7m5 0h8M2 18h12m5 0h3M9 3h5v6H9zM14 15h5v6h-5z'],
]
const icons = (c: Ctx, d: string, x: number, y: number, color = gray) => {
  c.save()
  c.translate(x, y)
  c.lineWidth = 2
  c.lineJoin = c.lineCap = 'round'
  c.strokeStyle = color
  c.stroke(new Path2D(d))
  c.restore()
}
const data = [
  0.16, 0.18, 0.29, 0.23, 0.28, 0.43, 0.39, 0.32, 0.37, 0.54, 0.51, 0.59, 0.49, 0.44, 0.51, 0.65, 0.79, 0.72,
  0.67, 0.78, 0.82, 0.76, 0.88, 0.96,
]
function curve(
  c: Ctx,
  values: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  fill: boolean,
) {
  const step = w / (values.length - 1)
  c.beginPath()
  c.moveTo(x, y - h * values[0])
  for (let i = 1; i < values.length; i++) {
    const mid = x + step * (i - 0.5)
    c.bezierCurveTo(mid, y - h * values[i - 1], mid, y - h * values[i], x + i * step, y - h * values[i])
  }
  c.lineWidth = 4
  c.strokeStyle = color
  c.stroke()
  if (fill) {
    const g = c.createLinearGradient(0, y - h, 0, y)
    g.addColorStop(0, color + '4a')
    g.addColorStop(1, color + '03')
    c.lineTo(x + w, y)
    c.lineTo(x, y)
    c.closePath()
    c.fillStyle = g
    c.fill()
  }
}
function sidebar(c: Ctx, customers: boolean) {
  box(c, 0, 0, 264, 820, 0, '#f8f9fc', line)
  c.save()
  c.translate(55, 56)
  c.rotate(-0.55)
  for (let i = -1; i <= 1; i++) {
    c.beginPath()
    c.ellipse(0, i * 9, 23, 8, 0, 0, 2 * Math.PI)
    c.fillStyle = ['#4326aa', purple, '#a595ff'][i + 1]
    c.fill()
  }
  c.restore()
  label(c, 'Orbit', 92, 57, 35, ink, 750)
  label(c, 'Workspace', 32, 137, 18, gray, 580)
  nav.forEach(([text, d], i) => {
    const active = i === (customers ? 1 : 0),
      y = 193 + 59 * i
    if (active) box(c, 17, y - 25, 230, 51, 11, '#eae6ff')
    icons(c, d, 35, y - 12, active ? purple : gray)
    label(c, text, 77, y + 1, 21, active ? purple : '#575a66', active ? 650 : 500)
  })
  box(c, 31, 491, 199, 1, 0, line)
  label(c, 'Saved views', 32, 537, 18, gray, 580)
  ;['Enterprise', 'Startups'].forEach((text, i) => {
    dot(c, 44, 591 + i * 51, 7, [purple, '#ff9865'][i])
    label(c, text, 72, 592 + i * 51, 20, '#575a66')
  })
  dot(c, 53, 757, 24, '#d6c9ff')
  label(c, 'AL', 53, 758, 17, '#5332b5', 680, 'center')
  label(c, 'Alex Lin', 91, 746, 20, ink, 650)
  label(c, 'Pro plan', 91, 773, 17, gray)
  icons(c, 'M4 9l7 7 7-7', 209, 746)
}
function overview(c: Ctx, n: number) {
  const cards = [
    ['Total revenue', '$48,290', '18.4%', purple],
    ['Customers', '2,846', '12.6%', '#22b5a1'],
    ['Conversion', '6.82%', '4.2%', '#ff8a4e'],
  ]
  cards.forEach(([title, value, growth, color], i) => {
    const x = 319 + i * 365
    box(c, x, 143, 339, 161, 18, '#fff', line)
    label(c, title, x + 26, 181, 21, gray, 530)
    label(c, value, x + 25, 231, 39, ink, 670)
    box(c, x + 25, 261, 92, 28, 14, '#e3f9ed')
    label(c, '↗ ' + growth, x + 71, 276, 17, '#16885d', 620, 'center')
    curve(
      c,
      data.slice(7 - i * 3, 19 - i * 3).map((a, j) => a * 0.67 + j * 0.028),
      x + 201,
      277,
      114,
      85,
      color,
      true,
    )
  })
  box(c, 319, 341, 1069, 431, 20, '#fff', line)
  label(c, 'Revenue', 351, 391, 27, ink, 660)
  dot(c, 1036, 391, 7, purple)
  label(c, 'This month', 1054, 392, 18, gray)
  dot(c, 1204, 391, 7, '#b8bfd8')
  label(c, 'Last month', 1222, 392, 18, gray)
  for (let i = 0; i < 5; i++) {
    const y = 458 + i * 60
    label(c, '$' + (60 - i * 15) + 'k', 395, y, 17, gray, 480, 'right')
    c.setLineDash([5, 6])
    icons(c, 'M0 0h929', 425, y, '#ebecf1')
    c.setLineDash([])
  }
  for (let i = 0; i < 6; i++) label(c, 'Jun ' + (1 + i * 5), 429 + i * 181, 734, 17, gray, 480, 'center')
  c.setLineDash([9, 9])
  curve(
    c,
    data.map((d, i) => d * 0.51 + 0.06 * Math.cos(i)),
    425,
    698,
    929,
    240,
    '#ccd0e2',
    false,
  )
  c.setLineDash([])
  curve(c, data, 425, 698, 929, 240, purple, true)
  const x = 425 + (n * 929) / 23,
    y = 698 - data[n] * 240
  c.setLineDash([5, 5])
  icons(c, 'M0 0v240', x, 458, '#aa9df9')
  c.setLineDash([])
  dot(c, x, y, 12, 'white')
  dot(c, x, y, 8, purple)
  box(c, x - 87, y - 87, 174, 60, 12, '#252334')
  label(c, '$' + Math.round(data[n] * 60000).toLocaleString('en-US'), x, y - 55, 24, '#fff', 620, 'center')
}
function customers(c: Ctx) {
  box(c, 318, 144, 1070, 629, 18, '#fff', line)
  label(c, 'All customers', 354, 193, 25, ink, 640)
  box(c, 319, 228, 1068, 51, 0, '#f8f9fc')
  ;['Name', 'Email', 'Plan', 'Revenue'].forEach((text, i) =>
    label(c, text, [354, 662, 1005, 1210][i], 254, 19, gray, 560),
  )
  const names = ['Alex Lin', 'Jamie Bell', 'Nora Chen', 'Amir Park', 'Ira Reed', 'Lea Wang', 'Theo Patel']
  names.forEach((name, i) => {
    const y = 311 + i * 70
    dot(c, 378, y, 20, ['#dcd4ff', '#ffd8bb', '#b1ede1'][i % 3])
    label(
      c,
      name
        .split(' ')
        .map((t) => t[0])
        .join(''),
      378,
      y + 1,
      15,
      ink,
      600,
      'center',
    )
    label(c, name, 418, y, 21, ink, 590)
    label(c, name.split(' ')[0].toLowerCase() + '@example.org', 663, y, 20, gray)
    box(c, 1005, y - 16, 103, 32, 16, i % 2 ? '#e6f7f5' : '#ede9ff')
    label(c, i % 2 ? 'Pro' : 'Business', 1057, y + 1, 17, i % 2 ? '#128078' : purple, 600, 'center')
    label(c, '$' + (3840 - 323 * i).toLocaleString('en-US'), 1210, y, 20, ink, 560)
    box(c, 345, y + 36, 1018, 1, 0, line)
  })
}
function cursor(c: Ctx, x: number, y: number) {
  c.save()
  c.translate(x, y)
  c.lineWidth = 3.5
  c.lineJoin = 'round'
  c.strokeStyle = '#fff'
  c.fillStyle = '#181826'
  c.shadowBlur = 7
  c.shadowColor = '#13142166'
  c.shadowOffsetY = 3
  const path = new Path2D('M0 0L4 37L13 27L21 43L29 39L21 24L35 23Z')
  c.stroke(path)
  c.fill(path)
  c.restore()
}
// Synthetic screen recording, generated entirely from the source frame index.
export function orbit() {
  const surface = canvas(1800, 1025),
    c = surface.getContext('2d')!
  c.scale(1.25, 1.25)
  return (f: number) => {
    const table = f >= 171 && f < 315
    const n = Math.round(13 + smooth((f - 30) / 65) * 6)
    box(c, 0, 0, 1440, 820, 0, '#fff')
    sidebar(c, table)
    label(c, table ? 'Customers' : 'Overview', 318, 76, 43, ink, 710)
    box(c, 1078, 49, 210, 52, 12, 'white', line)
    icons(c, 'M3 5h18v16H3z M3 10h18 M8 3v4 M16 3v4', 1096, 62)
    label(c, 'Last 30 days', 1131, 76, 18, ink, 540)
    icons(c, 'M5 10l6 6 6-6', 1250, 62)
    box(c, 1304, 49, 84, 52, 12, purple)
    icons(c, 'M12 3v12 M6 9l6 6 6-6 M3 16v5h18v-5', 1334, 63, '#fff')
    if (table) customers(c)
    else overview(c, n)
    let x = 425 + (n * 929) / 23 + 9,
      y = 708 - data[n] * 240
    for (const [a, b, tx, ty] of [
      [118, 164, 163, 252],
      [180, 218, 500, 315],
      [235, 270, 526, 456],
      [283, 309, 162, 197],
      [318, 353, 960, 570],
    ]) {
      const p = smooth((f - a) / (b - a))
      x += (tx - x) * p
      y += (ty - y) * p
    }
    for (const hit of [169, 313]) if (f >= hit && f < hit + 13) dot(c, x, y, 12 + (f - hit) * 2, '#7251f333')
    cursor(c, x, y)
    return surface
  }
}
