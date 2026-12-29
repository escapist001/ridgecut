import { useId, useMemo } from 'react'
import type { Note } from './notes.ts'
import { MapPinPlus, Pause, Play, Scissors, Undo2 } from 'lucide-react'
import { type Track, at, simplify } from './track.ts'
import { clamp, dist, meters } from './model.ts'
import type { L } from './Stage.tsx'

export function Graph({
  track,
  t,
  en,
  line,
  change,
  from = 0,
  to = 1,
}: {
  track: Track
  t: number
  en: boolean
  line: string
  change?: (t: number) => void
  from?: number
  to?: number
}) {
  const uid = useId()
  const path = useMemo(() => {
    const { points, distances, distance, min, max } = simplify(track, 1400)
    const y = (height: number) => 90 - (80 * (height - min)) / Math.max(max - min, 1)
    let edge = '',
      fill = '',
      prev = 0
    for (let i = 0; i < points.length; i++) {
      const p = points[i]
      const x = Math.round((distances[i] / distance) * 10000) / 10
      const coords = x + ' ' + y(p.missingEle ? min : p.ele).toFixed(2)
      if (i === 0 || p.breakBefore) {
        if (i) fill += 'L' + prev + ' 100Z'
        fill += 'M' + x + ' 100L' + coords
        edge += 'M' + coords
      } else {
        edge += 'L' + coords
        fill += 'L' + coords
      }
      prev = x
    }
    return { edge, fill: fill + 'L1000 100Z' }
  }, [track])
  const current = at(track, t)
  const v = current.missingEle
    ? 90
    : 90 - (80 * (current.ele - track.min)) / Math.max(1, track.max - track.min)
  return (
    <div className="graph">
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={uid} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={line} stopOpacity=".4" />
            <stop offset="1" stopColor={line} stopOpacity=".055" />
          </linearGradient>
          <clipPath id={uid + 'clip'}>
            <rect x={from * 1000} y="0" width={1000 * (change ? t : to - from)} height="100" />
          </clipPath>
        </defs>
        <path
          d="M0 10H1000M0 50H1000M0 90H1000"
          stroke="#d4d8d9"
          strokeDasharray="3 5"
          vectorEffect="non-scaling-stroke"
        />
        <path d={path.fill} fill="#e1e6e8" fillOpacity=".8" />
        <path
          d={path.edge}
          stroke="#89969c"
          vectorEffect="non-scaling-stroke"
          strokeWidth="1.5"
          strokeLinejoin="round"
          fill="none"
        />
        <g clipPath={'url(#' + uid + 'clip)'}>
          <path d={path.fill} fill="#fff" />
          <path d={path.fill} fill={'url(#' + uid + ')'} />
          <path
            d={path.edge}
            stroke={line}
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            fill="none"
          />
        </g>
      </svg>
      {change ? (
        <>
          <div className="hair" style={{ left: t * 100 + '%', color: line }}>
            <i style={{ top: v + '%' }} />
          </div>
          <input
            className="scrubber"
            type="range"
            min="0"
            max="1000"
            value={Math.round(1000 * t)}
            aria-label={en ? 'Route position' : 'Позиция на маршруте'}
            aria-valuetext={
              dist(t * track.distance, en) +
              (track.hasElevation && !current.missingEle ? ' · ' + meters(current.ele, en) : '')
            }
            onChange={(e) => change(clamp(e.currentTarget.valueAsNumber / 1000))}
          />
        </>
      ) : null}
    </div>
  )
}
type Props = {
  notes: Note[]
  onNotes: () => void
  track: Track
  t: number
  en: boolean
  l: L
  playing: boolean
  toggle: () => void
  speed: number
  cycle: () => void
  trim: () => void
  restore?: () => void
  change: (v: number) => void
  line: string
}
export function Profile({
  notes,
  onNotes,
  track,
  t,
  en,
  l,
  playing,
  toggle,
  speed,
  cycle,
  trim,
  restore,
  change,
  line,
}: Props) {
  const point = at(track, t)
  return (
    <section className="player" aria-label={l('Профиль высоты', 'Elevation profile')}>
      <div className="transport">
        <button
          className="play"
          aria-label={playing ? l('Пауза', 'Pause') : l('Воспроизвести', 'Play')}
          onClick={toggle}
        >
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <div className="progress">
          <b>{dist(track.distance * t, en)}</b>
          <span>
            {track.hasElevation && !point.missingEle ? meters(point.ele, en) : l('Без высот', 'No elevation')}
          </span>
        </div>
        <button className="speed" onClick={cycle} title={l('Скорость воспроизведения', 'Playback speed')}>
          {speed}×
        </button>
      </div>
      <div className="profile">
        <Graph {...{ track, t, en, line, change }} />
        {notes.map((n) => (
          <i className="pinTick" aria-hidden="true" key={n.at} style={{ left: n.at * 100 + '%' }} />
        ))}
        <div className="axis">
          {[0, 0.25, 0.5, 0.75, 1].map((p, i) => (
            <span key={p}>
              {i === 4
                ? dist(track.distance, en)
                : i === 0
                  ? '0'
                  : ((p * track.distance) / 1000).toFixed(1).replace('.', en ? '.' : ',')}
            </span>
          ))}
        </div>
      </div>
      <div className="cut">
        <button
          className="pin"
          title={l('Отметки', 'Places')}
          aria-label={l('Отметки', 'Places')}
          onClick={onNotes}
        >
          <MapPinPlus />
          {!!notes.length && <small>{notes.length}</small>}
        </button>
        <button aria-label={l('Обрезать', 'Trim')} onClick={trim} className="secondary">
          <Scissors />
          {l('Обрезать', 'Trim')}
        </button>
        {restore && (
          <button
            onClick={restore}
            aria-label={l('Вернуть весь трек', 'Restore full track')}
            title={l('Вернуть весь трек', 'Restore full track')}
          >
            <Undo2 />
          </button>
        )}
      </div>
    </section>
  )
}
