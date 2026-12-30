import { clamp, extents, localProjector, type Camera, type Model } from './model.ts'

const frame = { left: 140, top: 397, right: 1740, bottom: 1410 }
const original = { x: 995, y: 950, scale: 1060 }
const pin = 26

// Ортографическая проекция из Relief.draw в единичном масштабе.
// Прямоугольник под текстом оставляем свободным, когда хватает места.
// Впритык учитываем две строки отдельно: число крупнее подписи диапазона.
export function sectionFit(model: Model, cam: Camera, high: number, flat: boolean) {
  const { field } = model
  const pitch = flat && field ? Math.PI / 2 : cam.pitch
  const ca = Math.cos(cam.yaw),
    sa = Math.sin(cam.yaw)
  const sp = Math.sin(pitch),
    cp = Math.cos(pitch) * high
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  const directions = [0.35, 0.5, 0.75, 1, 1.5, 2.5].map((k) => ({ k, edge: Infinity, line: Infinity }))
  function include(a: number, b: number, c: number, route = false) {
    const x = ca * a - sa * c,
      y = (sa * a + ca * c) * sp - b * cp
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
    for (const axis of directions) {
      const bound = y + axis.k * x
      if (route) axis.line = Math.min(axis.line, bound)
      else axis.edge = Math.min(axis.edge, bound)
    }
  }

  // Дно и стенки имеют те же углы, что и сетка в relief.ts.
  for (const a of [-0.5, 0.5]) for (const c of [-0.5, 0.5]) include(a, -0.057, c)
  if (field && !flat) {
    const { low, scale } = extents(field)
    const data = field.heights
    const n = field.size - 1
    const steps = Math.min(n, 220)
    for (let j = 0; j <= steps; j++) {
      const row = Math.round((j / steps) * n) * (n + 1)
      for (let i = 0; i <= steps; i++) {
        const altitude = data[row + Math.round((i / steps) * n)]!
        include(i / steps - 0.5, (altitude - low) * scale, j / steps - 0.5)
      }
    }
    // Маркер на обрезанном ребре может оказаться на пике исходной
    // сетки, пропущенном при отрисовке. Тут важна только верхняя
    // граница: по горизонтали и снизу все узлы уже внутри основания.
    if (n > steps) {
      const dx = (sa * sp) / n,
        dh = scale * cp
      let highest = top
      for (let j = 0; j <= n; j++) {
        const row = j * (n + 1)
        const y = (ca * (j / n - 0.5) - 0.5 * sa) * sp + low * dh
        for (let i = 0; i <= n; i++) highest = Math.min(highest, y + i * dx - data[row + i]! * dh)
      }
      top = highest
    }
  }
  const project = localProjector(model)
  for (const p of model.track.points) include(...project(p), true)

  const room = Math.min(
    original.scale,
    (frame.right - frame.left) / (right - left),
    (frame.bottom - frame.top) / (bottom - top),
  )
  let cost = Infinity
  let choice = original
  // Если модель полностью с одной стороны прямой y + kx = cut, ни одна
  // из её граней не перекроет лежащий с другой стороны текст. Смотрим
  // несколько наклонов и выбираем наименьшее изменение исходной композиции.
  for (const { k, edge, line } of directions) {
    const far = bottom + k * right
    const radius = pin * Math.hypot(1, k)
    for (const full of [true, false]) {
      const cut = full ? 700 + 635 * k : Math.max(610 + 590 * k, 700 + 475 * k)
      const space = frame.bottom + k * frame.right - cut
      const scale = Math.min(room, space / (far - edge), (space - radius) / (far - line))
      const need = cut - Math.min(edge * scale, line * scale - radius)
      const maxY = frame.bottom - bottom * scale
      const x = clamp(original.x, Math.max(frame.left - left * scale, (need - maxY) / k), frame.right - right * scale)
      const y = clamp(original.y, Math.max(frame.top - top * scale, need - k * x), maxY)
      if (scale === original.scale && x === original.x && y === original.y) return { x, y, scale }
      const score = 3 * (original.scale - scale) + Math.hypot(x - original.x, y - original.y) + (full ? 0 : 90)
      if (score < cost) {
        cost = score
        choice = { x, y, scale }
      }
    }
  }
  return choice
}
