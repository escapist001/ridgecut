import type { Track } from './track.ts'

// Собираем новый документ только из видимых точек. Исходный XML может
// содержать имя владельца, время, пульс и приватные путевые точки.
export function routeFile(track: Track) {
  const values: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Ridgecut" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>',
  ]
  // На коротком остатке километра обычное округление может слить две точки.
  const digits = track.distance < 1 ? 13 : 8
  for (const point of track.points) {
    if (point.breakBefore) values.push('</trkseg><trkseg>')
    const row = '<trkpt lat="' + point.lat.toFixed(digits) + '" lon="' + point.lon.toFixed(digits) + '"'
    values.push(
      point.missingEle || !track.hasElevation
        ? row + '/>'
        : row + '><ele>' + point.ele.toFixed(2) + '</ele></trkpt>',
    )
  }
  values.push('</trkseg></trk></gpx>')
  return new Blob([values.join('\n')], { type: 'application/gpx+xml' })
}
export function saveLocal(data: Blob, filename: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(data)
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
