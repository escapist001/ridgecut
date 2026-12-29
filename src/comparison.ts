import { at, simplify, type Track } from './track.ts'

export type Scale = 'progress' | 'km'

export function comparisonAxis(a: Track, b: Track, scale: Scale) {
  const known = [a, b].filter((t) => t.hasElevation)
  // Общая высотная шкала с небольшим полем над вершиной и под самой низкой точкой.
  const low = known.length ? Math.min(...known.map((t) => t.min)) : 0
  const high = known.length ? Math.max(...known.map((t) => t.max)) : 0
  const pad = Math.max(2, (high - low) * 0.06)
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(1, (high - low) / 5))))
  const min = Math.floor((low - pad) / step) * step
  const max = Math.ceil((high + pad) / step) * step
  return {
    min,
    max,
    empty: known.length === 0,
    length: scale === 'km' ? Math.max(a.distance, b.distance) : null,
    y: (height: number) => (max - height) / (max - min),
  }
}

type Axis = ReturnType<typeof comparisonAxis>

export function readPosition(track: Track, axis: Axis, position: number) {
  const distance = Math.min(1, Math.max(0, position)) * (axis.length ?? track.distance)
  // В режиме километров после финиша короткого маршрута продолжать его линию нельзя.
  if (distance > track.distance + 1e-7) return null
  const point = at(track, distance / track.distance)
  return { distance, height: point.missingEle || !track.hasElevation ? null : point.ele }
}

export function profileLines(track: Track, axis: Axis) {
  const { points, distances } = simplify(track, 1200)
  const width = axis.length ?? track.distance
  let line = '',
    fill = '',
    segment = '',
    start = '',
    end = ''
  function close() {
    if (!segment) return
    line += segment
    fill += segment + 'L' + end + ' 200L' + start + ' 200Z'
    segment = ''
  }
  for (let i = 0; i < points.length; i++) {
    const point = points[i]!
    if (point.breakBefore || point.missingEle) close()
    if (point.missingEle) continue
    end = ((1000 * distances[i]!) / width).toFixed(2)
    if (!segment) start = end
    segment += (segment ? 'L' : 'M') + end + ' ' + (200 * axis.y(point.ele)).toFixed(2)
  }
  close()
  return { line, fill }
}

export function totals(track: Track) {
  // При неполной записи разница по суммарному набору высоты вводила бы в заблуждение.
  const complete = track.hasElevation && !track.points.some((p) => p.missingEle)
  return {
    distance: track.distance,
    ascent: complete ? track.ascent : null,
    descent: complete ? track.descent : null,
    highest: complete ? track.max : null,
  }
}
