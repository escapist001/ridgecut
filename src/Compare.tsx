import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Upload } from 'lucide-react'
import type { L } from './Stage.tsx'
import { demoIds, meters, titles, type Demo, type Model } from './model.ts'
import { makeTrack, type Track } from './track.ts'
import { comparisonAxis, profileLines, readPosition, totals, type Scale } from './comparison.ts'
import ParseWorker from './parse.worker.ts?worker'
import './compare.css'

type Props = { model: Model; heading: string; l: L; en: boolean }
type Loaded = { key: Demo | 'gpx'; track: Track }

function useComparison(demo: Demo | undefined, en: boolean) {
  const [request, setRequest] = useState<Demo | File | null>(demo === 'alps' ? 'fuji' : 'alps')
  const [loaded, setLoaded] = useState<Loaded>()
  const [uploaded, setUploaded] = useState<Track>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const { signal } = controller
    let worker: Worker | undefined
    const fail = (message: string) => {
      if (signal.aborted) return
      setError(message)
      setRequest(null)
    }
    const finish = (result: Loaded) => {
      if (signal.aborted) return
      if (result.key === 'gpx') setUploaded(result.track)
      setLoaded(result)
      setRequest(null)
    }
    setError('')
    if (typeof request === 'string') {
      // Для второй линии достаточно точек. Сетку рельефа загружать незачем.
      fetch('./demos/' + request + '.json', { signal })
        .then((response) => {
          if (!response.ok) throw Error()
          return response.json()
        })
        .then(({ points }) => finish({ key: request, track: makeTrack(titles[request][1], points) }))
        .catch(() =>
          fail(en ? 'Could not load the route. Try another one.' : 'Маршрут не загрузился. Выбери другой.'),
        )
    } else if (request.size > 12 * 1024 * 1024) {
      fail(en ? 'Choose a GPX file up to 12 MiB.' : 'Выбери GPX размером до 12 МиБ.')
    } else {
      const badFile = en
        ? 'Could not read the file. Check your GPX.'
        : 'Не удалось прочитать файл. Проверь GPX.'
      request
        .text()
        .then((xml) => {
          if (signal.aborted) return
          worker = new ParseWorker()
          worker.onmessage = ({ data }: MessageEvent<{ track?: Track; error?: string }>) => {
            if (data.track) finish({ key: 'gpx', track: data.track })
            else fail((!en && data.error) || badFile)
          }
          worker.onerror = () => fail(badFile)
          worker.postMessage({ id: 1, xml })
        })
        .catch(() => fail(badFile))
    }
    return () => {
      controller.abort()
      worker?.terminate()
    }
  }, [request, en])

  function select(key: string) {
    setError('')
    if (key === 'gpx' && uploaded) {
      setRequest(null)
      setLoaded({ key, track: uploaded })
    } else if (demoIds.includes(key as Demo)) setRequest(key as Demo)
  }

  return {
    loaded,
    uploaded,
    error,
    select,
    open: setRequest,
    loading: !!request,
    selected: typeof request === 'string' ? request : (loaded?.key ?? ''),
  }
}

const ticks = [0, 0.25, 0.5, 0.75, 1]

function Profiles({ a, b, names, l, en }: { a: Track; b: Track; names: string[]; l: L; en: boolean }) {
  const id = useId()
  const [scale, setScale] = useState<Scale>('progress')
  const [step, setStep] = useState(500)
  const position = step / 1000
  const tracks = useMemo(() => [a, b], [a, b])
  const axis = useMemo(() => comparisonAxis(a, b, scale), [a, b, scale])
  const paths = useMemo(() => tracks.map((track) => profileLines(track, axis)), [tracks, axis])
  const [first, second] = useMemo(() => tracks.map(totals), [tracks])
  const readings = tracks.map((track) => readPosition(track, axis, position))
  const height = (value: number | null | undefined) => (value == null ? '—' : meters(value, en))
  const km = l('км', 'km')
  const m = l('м', 'm')
  const number = (n: number, precision: number) => n.toFixed(precision).replace('.', en ? '.' : ',')
  const distance = (n: number) => (n < 1000 ? meters(n, en) : number(n / 1000, 2) + ' ' + km)
  const xMark = (x: number) =>
    axis.length === null
      ? number(x * 100, Math.round(x * 1000) % 10 === 0 ? 0 : 1) + '%'
      : distance(x * axis.length)
  const ariaText = readings
    .map(
      (r, i) =>
        names[i] +
        ' ' +
        (r ? height(r.height) + ', ' + distance(r.distance) : l('после финиша', 'past finish')),
    )
    .join('. ')
  const inMeters = Math.max(a.distance, b.distance) < 1000
  const rows = [
    [l('Длина', 'Length'), inMeters ? m : km, first.distance, second.distance],
    [l('Набор', 'Gain'), m, first.ascent, second.ascent],
    [l('Спуск', 'Loss'), m, first.descent, second.descent],
    [l('Максимум', 'High point'), m, first.highest, second.highest],
  ] as const

  return (
    <>
      <div className="rc-readings">
        {readings.map((reading, i) => (
          <div key={i}>
            <strong>{height(reading?.height)}</strong>
            <span>{reading ? distance(reading.distance) : l('После финиша', 'Past finish')}</span>
          </div>
        ))}
      </div>

      {!axis.empty && (
        <>
          <div className="rc-axis">
            <h3>{l('Профиль высоты', 'Elevation profile')}</h3>
            <div className="switch" role="group" aria-label={l('Шкала расстояния', 'Distance scale')}>
              <button type="button" aria-pressed={scale === 'progress'} onClick={() => setScale('progress')}>
                {l('% пути', '% route')}
              </button>
              <button type="button" aria-pressed={scale === 'km'} onClick={() => setScale('km')}>
                {km}
              </button>
            </div>
          </div>
          <div className="rc-plot">
            <div aria-hidden="true">
              {[axis.max, (axis.max + axis.min) * 0.5, axis.min].map((value) => (
                <div className="rc-horizontal" key={value} style={{ top: axis.y(value) * 100 + '%' }}>
                  <span>{meters(value, en)}</span>
                </div>
              ))}
              {ticks.map((t) => (
                <div
                  key={t}
                  className={t === 0.25 || t === 0.75 ? 'rc-vertical rc-minor' : 'rc-vertical'}
                  style={{ left: t * 100 + '%' }}
                >
                  <span style={{ transform: 'translateX(-' + t * 100 + '%)' }}>{xMark(t)}</span>
                </div>
              ))}
              <svg width="1000" height="200" viewBox="0 0 1000 200" preserveAspectRatio="none">
                {paths.map(({ line, fill }, i) => (
                  <g key={i} className={i ? 'rc-b' : 'rc-a'}>
                    <defs>
                      <linearGradient id={id + i} x1="0" x2="0" y1="0" y2="1">
                        <stop stopColor="currentColor" stopOpacity=".19" />
                        <stop offset="1" stopColor="currentColor" stopOpacity=".025" />
                      </linearGradient>
                    </defs>
                    <path d={fill} fill={'url(#' + id + i + ')'} />
                    <path
                      d={line}
                      fill="none"
                      stroke="currentColor"
                      vectorEffect="non-scaling-stroke"
                      strokeWidth="2.25"
                      strokeLinejoin="round"
                    />
                  </g>
                ))}
              </svg>
              <div className="rc-needle" style={{ left: position * 100 + '%' }}>
                {readings.map(
                  (reading, i) =>
                    reading?.height != null && (
                      <i
                        key={i}
                        className={i ? 'rc-b' : 'rc-a'}
                        style={{ top: axis.y(reading.height) * 100 + '%' }}
                      />
                    ),
                )}
              </div>
              <b
                className="rc-value"
                style={{ left: 'clamp(0px, ' + position * 100 + '%, calc(100% - 47px))' }}
              >
                {xMark(position)}
              </b>
            </div>
            <input
              aria-label={l('Позиция сравнения', 'Comparison position')}
              aria-valuetext={xMark(position) + '. ' + ariaText}
              type="range"
              min="0"
              max="1000"
              value={step}
              onChange={(event) => setStep(event.currentTarget.valueAsNumber)}
              onPointerMove={(event) => {
                if (
                  event.pointerType !== 'mouse' ||
                  event.buttons ||
                  event.currentTarget.matches(':focus-visible')
                )
                  return
                const rect = event.currentTarget.getBoundingClientRect()
                setStep(
                  Math.min(1000, Math.max(0, Math.round(((event.clientX - rect.left) * 1000) / rect.width))),
                )
              }}
            />
          </div>
        </>
      )}

      <table className="rc-totals" aria-label={l('Сравнение маршрутов', 'Route comparison')}>
        <thead>
          <tr>
            <th scope="col">{l('Маршрут', 'Route')}</th>
            <th scope="col" title={names[0]}>
              <span className="rc-a">A</span>
            </th>
            <th scope="col" title={names[1]}>
              <span className="rc-b">B</span>
            </th>
            <th scope="col">B − A</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, unit, left, right]) => {
            const precision = unit === km ? 2 : 0
            const stepMeters = unit === km ? 10 : 1
            const format = (n: number | null) => (n == null ? '—' : number(n / 10 ** precision, precision))
            // Вычитаем уже округлённые значения, чтобы итог сходился с обоими столбцами.
            const x = left == null ? null : Math.round(left / stepMeters)
            const y = right == null ? null : Math.round(right / stepMeters)
            const delta = x == null || y == null ? null : y - x
            return (
              <tr key={label}>
                <th scope="row">
                  {label}
                  <small>, {unit}</small>
                </th>
                <td>{format(x)}</td>
                <td>{format(y)}</td>
                <td>
                  {delta != null && delta > 0 ? '+' : ''}
                  {format(delta)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {(first.ascent == null || second.ascent == null) && (
        <p className="rc-note">
          {axis.empty
            ? l(
                'Оба трека без высот. Можно сравнить длину.',
                'Neither route has elevation data. Only length is available.',
              )
            : l(
                'Для части пути нет высот. Прочерк означает, что данных для расчёта не хватает.',
                'Some elevations are missing. A dash means there is not enough data to calculate a value.',
              )}
        </p>
      )}
    </>
  )
}

export default function Compare({ model, heading, l, en }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const { loaded, uploaded, loading, error, select, selected, open } = useComparison(model.demo, en)
  const title = (id: Demo) => titles[id][en ? 1 : 0]
  const uploadTitle = uploaded?.name === 'Маршрут GPX' && en ? 'GPX route' : (uploaded?.name ?? 'GPX')
  const other = loaded?.key === 'gpx' ? uploadTitle : loaded ? title(loaded.key) : ''
  return (
    <div className="rc-compare">
      <div className="rc-routes">
        <div className="rc-first" title={heading}>
          <b className="rc-a">A</b>
          <span>{heading}</span>
        </div>
        <div className="rc-second">
          <div className="rc-picker">
            <b className="rc-b">B</b>
            <select
              aria-label={l('Второй маршрут', 'Second route')}
              value={selected}
              title={other}
              onChange={(e) => select(e.currentTarget.value)}
            >
              {!selected && (
                <option value="" disabled>
                  {l('Выбери трек', 'Choose route')}
                </option>
              )}
              {demoIds.map((key) => (
                <option value={key} key={key}>
                  {title(key)}
                </option>
              ))}
              {uploaded && <option value="gpx">{uploadTitle}</option>}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>
          <button
            type="button"
            className="rc-upload"
            aria-label={l('Загрузить второй GPX', 'Load second GPX')}
            title={l('Файл останется в браузере', 'Your file stays in the browser')}
            onClick={() => file.current?.click()}
          >
            <Upload aria-hidden="true" />
            GPX
          </button>
          <input
            ref={file}
            type="file"
            accept=".gpx,application/gpx+xml"
            aria-label={l('Файл второго маршрута', 'Second route file')}
            hidden
            onChange={(event) => {
              const selectedFile = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (selectedFile) open(selectedFile)
            }}
          />
        </div>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {loading && (
        <p className="rc-loading" role="status">
          {l('Читаю маршрут…', 'Reading route…')}
        </p>
      )}
      {loaded && (
        <div hidden={loading}>
          <Profiles a={model.track} b={loaded.track} names={[heading, other]} l={l} en={en} />
        </div>
      )}
    </div>
  )
}
