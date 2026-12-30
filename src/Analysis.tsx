import { useMemo, useState, useRef, useEffect, type CSSProperties } from 'react'
import {
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  ImageDown,
  Mountain,
  Table2,
} from 'lucide-react'
import type { Relief } from './relief.ts'
import { Stage, type L } from './Stage.tsx'
import { clamp, meters, type Camera, type Model, type Style } from './model.ts'
import { crop, simplify, type Track } from './track.ts'
import { routeFile, saveLocal } from './gpxOut.ts'
import { bestClimb, splitCsv, splitTrack, type Split } from './splits.ts'
import {
  drawOverview,
  direction,
  findSplit,
  labelDistance,
  renderSheet,
  slope,
  spanText,
} from './splitVisual.ts'
import './analysis.css'

type Props = {
  model: Model
  heading: string
  cam: Camera
  view: Relief
  high: number
  en: boolean
  theme: Style
  t: number
  l: L
  locate: (t: number, cam: Camera) => void
}
const pageSize = 60
const noop = () => {}
function measureOptions(distance: number) {
  // Не заполняем экран десятками тысяч строк, если в файле записано кругосветное путешествие.
  if (distance > 5_000_000) {
    const scale = 10 ** Math.ceil(Math.log10(distance / 5_000_000))
    return [250, 500, 1000, 5000].map((v) => v * scale)
  }
  return distance < 1000 ? (distance < 200 ? [10, 25, 50, 100] : [50, 100, 250, 500]) : [250, 500, 1000, 5000]
}
function span(n: number, en: boolean) {
  return n < 1000 ? meters(n, en) : String(n / 1000) + (en ? ' km' : ' км')
}
function Overview({
  track,
  rows,
  row,
  en,
  l,
  select,
}: {
  track: Track
  rows: Split[]
  row: Split
  en: boolean
  l: L
  select: (n: number) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const redraw = () => {
      const width = canvas.clientWidth,
        height = canvas.clientHeight
      if (!width || !height) return
      const scale = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      const c = canvas.getContext('2d')!
      c.scale(scale, scale)
      drawOverview(c, track, rows, row, width, height)
    }
    redraw()
    const observer = new ResizeObserver(redraw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [track, rows, row])
  const center = (row.start + row.end) / 2
  const i = findSplit(rows, center)
  return (
    <div className="gradeChart">
      <div className="gradeRange">
        <canvas aria-hidden="true" ref={ref} />
        <input
          type="range"
          min="0"
          max={100000}
          step="1"
          value={Math.round((100000 * center) / track.distance)}
          onChange={(e) => select(findSplit(rows, (e.currentTarget.valueAsNumber * track.distance) / 100000))}
          aria-label={l('Выбор отрезка на профиле', 'Select split on profile')}
          aria-valuetext={spanText(row, en) + ' · ' + slope(row.grade, en)}
          onKeyDown={(e) => {
            const next = (
              {
                ArrowLeft: i - 1,
                ArrowRight: i + 1,
                ArrowUp: i + 1,
                ArrowDown: i - 1,
                Home: 0,
                End: rows.length - 1,
                PageUp: i + 10,
                PageDown: i - 10,
              } as Record<string, number>
            )[e.key]
            if (next !== undefined) {
              e.preventDefault()
              select(clamp(next, 0, rows.length - 1))
            }
          }}
        />
      </div>
      <div className="gradeAxis">
        <span>0</span>
        <span>{labelDistance(track.distance / 2, en)}</span>
        <span>{labelDistance(track.distance, en)}</span>
      </div>
    </div>
  )
}

export default function Analysis({ model, heading, cam, view, high, theme, t, l, en, locate }: Props) {
  const { track } = model
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 900px)').matches)
  useEffect(() => {
    const media = matchMedia('(max-width: 900px)')
    const update = () => setCompact(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const options = useMemo(() => measureOptions(track.distance), [track])
  const [step, chooseStep] = useState(
    options.find((n) => n >= 1000) ?? (options[1] <= track.distance ? options[1] : options[0]),
  )
  const [camera, move] = useState({ ...cam, zoom: 1 })
  const [favorite, prefer] = useState(true)
  const [anchor, seek] = useState(t * track.distance)
  const [saving, setSaving] = useState(false)
  const [error, warn] = useState('')
  const choices = useMemo(() => splitTrack(track, step), [track, step])
  const climb = useMemo(() => bestClimb(track, step), [track, step])
  const profile = useMemo(() => simplify(track, 1700), [track])
  const best = favorite && !!climb
  const idx = findSplit(choices, best ? (climb.start + climb.end) * 0.5 : anchor)
  const row = best ? climb : choices[idx]
  const slice = useMemo(() => crop(track, row.start / track.distance, row.end / track.distance), [track, row])
  const highlight = useMemo(() => simplify(slice, 1100), [slice])
  const current = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const offset = Math.floor(idx / pageSize) * pageSize
  const numbered = choices.at(-1)!.part !== 1
  const digits = String(choices.length).length
  const ordinal = (n: number) => String(n + 1).padStart(Math.max(2, digits), '0')
  const label = best ? l('Уклон на ', 'Grade over ') + span(step, en) : l('Отрезок ', 'Split ') + ordinal(idx)
  const color = direction(row)
  const center = ((row.start + row.end) * 0.5) / track.distance
  const go = (n: number) => {
    const next = choices[n]
    if (next) {
      prefer(false)
      seek((next.start + next.end) / 2)
    }
  }
  const metric = (n: number | null) => (n === null ? '—' : meters(n, en))
  useEffect(() => {
    const el = current.current,
      container = list.current
    if (!el || !container) return
    // Прокручивается только список, а карта и сам диалог остаются неподвижны.
    const a = el.getBoundingClientRect(),
      b = container.getBoundingClientRect()
    if (a.top < b.top || a.bottom > b.bottom) container.scrollTop += a.top - b.top - (b.height - a.height) / 2
  }, [idx, step, best])
  const picture = async () => {
    if (saving) return
    setSaving(true)
    warn('')
    try {
      await document.fonts.ready
      if (!list.current) return
      const sheet = renderSheet({
        model,
        heading,
        track: profile,
        section: highlight,
        rows: choices,
        row,
        label,
        view,
        cam: camera,
        high,
        en,
      })
      const blob = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, 'image/png'))
      if (!blob) throw Error('PNG')
      if (list.current) saveLocal(blob, 'ridgecut-split.png')
    } catch {
      warn(l('Не удалось создать PNG. Попробуй ещё раз.', 'Could not create the PNG. Try again.'))
    } finally {
      setSaving(false)
    }
  }
  // На телефоне сохранение доступно сразу под выбранным подъёмом, до длинной таблицы.
  const downloads = (
    <>
      <div className="splitDownloads">
        <button onClick={picture} className="primary" disabled={saving}>
          <ImageDown />
          {saving ? '…' : l('Карточка PNG', 'PNG card')}
        </button>
        <button
          aria-label={l('Скачать GPX отрезка', 'Download split GPX')}
          title={l('GPX выбранного отрезка', 'Selected split GPX')}
          onClick={() => saveLocal(routeFile(slice), 'ridgecut-split.gpx')}
        >
          <ArrowDownToLine />
          GPX
        </button>
        <button
          aria-label={l('Скачать CSV всех отрезков', 'Download CSV of all splits')}
          title={l('Таблица всех отрезков', 'All splits')}
          onClick={() =>
            saveLocal(
              new Blob([splitCsv(choices, en)], {
                type: 'text/csv;charset=utf-8',
              }),
              'ridgecut-splits.csv',
            )
          }
        >
          <Table2 />
          CSV
        </button>
      </div>
      <small>
        {l(
          'GPX сохранит координаты отрезка, PNG — весь видимый трек, CSV — таблицу без координат.',
          'GPX includes split coordinates. PNG shows the visible route. CSV contains all rows without coordinates.',
        )}
      </small>
      {error && <p role="alert">{error}</p>}
    </>
  )
  return (
    <div className="splitArea" style={{ '--grade': color } as CSSProperties}>
      <section className="splitPaper" aria-label={l('Выбранный участок', 'Selected section')}>
        <div className="splitMap">
          <Stage
            notes={[]}
            {...{ view, model, en, l, theme, high, move, highlight }}
            cam={camera}
            t={center}
            ready={true}
            setReady={noop}
            line={color}
            focus={false}
            toggleFocus={noop}
            onError={noop}
          />
          <div className="splitLabel">
            <div className="splitTitle">
              {model.demo && <small>{l('Демо', 'Demo')}</small>}
              <span>{heading}</span>
            </div>
            <div role="status" className="splitReadout">
              <span>{label}</span>
              <strong>{slope(row.grade, en)}</strong>
              <b>{spanText(row, en)}</b>
            </div>
          </div>
          <button
            className="splitLocate"
            onClick={() => locate(center, camera)}
            title={l('Показать середину в редакторе', 'Go to midpoint in editor')}
          >
            <Crosshair />
            {l('К точке', 'Locate')}
          </button>
        </div>
        <div className="splitValues">
          {[
            [l('Длина', 'Length'), labelDistance(row.length, en)],
            [l('Набор', 'Ascent'), metric(row.gain)],
            [l('Спуск', 'Descent'), metric(row.loss)],
            [
              l('Перепад', 'Change'),
              (row.delta !== null && Math.round(row.delta) > 0 ? '+' : '') + metric(row.delta),
            ],
          ].map(([key, v]) => (
            <div key={key}>
              <small>{key}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <Overview track={profile} rows={choices} {...{ row, en, l }} select={go} />
        <div className="splitKey">
          <span>
            <i />
            {l('Подъём', 'Uphill')}
          </span>
          <span>
            <i />
            {l('Спуск', 'Downhill')}
          </span>
          <small>
            {!model.field
              ? 'GPX'
              : model.demo === 'alps'
                ? 'Mapzen · Copernicus'
                : model.demo
                  ? 'Mapzen · USGS'
                  : 'Mapzen / AWS Terrain Tiles'}
          </small>
        </div>
      </section>
      <section className="splitPanel" aria-label={l('Отрезки', 'Splits')}>
        <div className="splitSteps" role="group" aria-label={l('Длина отрезка', 'Split length')}>
          {options.map((n) => (
            <button
              key={n}
              aria-pressed={step === n}
              onClick={() => {
                chooseStep(n)
                seek(center * track.distance)
              }}
            >
              {span(n, en)}
            </button>
          ))}
        </div>
        {climb ? (
          <button className="steepest" aria-pressed={best} onClick={() => prefer(true)}>
            <Mountain />
            <span>
              {l('Самый крутой подъём', 'Steepest climb') + ' · ' + span(step, en)}
              <small>{spanText(climb, en)}</small>
            </span>
            <b>{slope(climb.grade, en)}</b>
          </button>
        ) : (
          <p className="splitEmpty">
            {!track.hasElevation
              ? l(
                  'В записи нет высот. Можно выбрать отрезок по расстоянию и скачать его GPX.',
                  'No elevation recorded. Select a distance to download its GPX.',
                )
              : l(
                  'Подъёма такой длины нет. Попробуй уменьшить шаг.',
                  'No net climb over this distance. Try a shorter split.',
                )}
          </p>
        )}
        {compact && <div className="splitFoot mobileDownloads">{downloads}</div>}
        <div className="splitHeading splitColumns" aria-hidden="true">
          <span>
            {l('Отрезок', 'Split')} · {choices.length}
          </span>
          <span>{l('↑ м', '↑ m')}</span>
          <span>{l('↓ м', '↓ m')}</span>
          <span>{l('Уклон', 'Grade')}</span>
        </div>
        <div
          className="splitRows"
          ref={list}
          role="group"
          aria-label={l('Выбрать отрезок', 'Select a split')}
        >
          {choices.slice(offset, offset + pageSize).map((r, i) => {
            const id = i + offset
            const title = spanText(r, en)
            return (
              <button
                key={id}
                ref={idx === id ? current : undefined}
                className="splitColumns splitRow"
                aria-pressed={!best && id === idx}
                onClick={() => go(id)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    const target = id + (e.key === 'ArrowUp' ? -1 : 1)
                    if (!choices[target]) return
                    e.preventDefault()
                    go(target)
                    requestAnimationFrame(() => current.current?.focus({ preventScroll: true }))
                  }
                }}
                aria-label={
                  (numbered ? l('Часть ', 'Part ') + r.part + ', ' : '') +
                  l('Отрезок ', 'Split ') +
                  (id + 1) +
                  ', ' +
                  title +
                  l(', набор ', ', ascent ') +
                  metric(r.gain) +
                  l(', спуск ', ', descent ') +
                  metric(r.loss) +
                  l(', уклон ', ', grade ') +
                  slope(r.grade, en)
                }
              >
                <span>
                  <small>
                    {numbered ? r.part + '·' : ''}
                    {ordinal(id)}
                  </small>
                  {title}
                </span>
                <span>{r.gain === null ? '—' : Math.round(r.gain)}</span>
                <span>{r.loss === null ? '—' : Math.round(r.loss)}</span>
                <b
                  className={
                    r.grade !== null && Math.abs(r.grade) >= 0.05
                      ? r.grade < 0
                        ? 'negative'
                        : 'positive'
                      : ''
                  }
                >
                  {slope(r.grade, en)}
                </b>
              </button>
            )
          })}
        </div>
        {choices.length > pageSize && (
          <div className="splitPages">
            <button
              disabled={!offset}
              aria-label={l('Предыдущие отрезки', 'Previous splits')}
              onClick={() => go(offset - 1)}
            >
              <ChevronLeft />
            </button>
            <span>
              {offset + 1}–{Math.min(choices.length, offset + pageSize)} / {choices.length}
            </span>
            <button
              disabled={offset + pageSize >= choices.length}
              aria-label={l('Следующие отрезки', 'Next splits')}
              onClick={() => go(offset + pageSize)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
        <div className="splitFoot">
          <p>
            {l(
              'Уклон показывает перепад в метрах на 100 м по горизонтали. Лучший подъём ищем по всему пути, в том числе между отметками.',
              'Grade is the change in elevation per 100 horizontal metres. The steepest climb can start anywhere along the track.',
            )}
          </p>
          {!compact && downloads}
        </div>
      </section>
    </div>
  )
}
