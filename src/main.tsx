import { useEffect, useMemo, useRef, useState, lazy, Suspense, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Upload,
  ChartSpline,
  ArrowUpRight,
  ChevronDown,
  Check,
  HelpCircle,
  Pencil,
  Mountain,
  Layers3,
  Route,
  TrendingUp,
  TrendingDown,
  SlidersHorizontal,
  X,
  ShieldCheck,
  ArrowDownToLine,
  RefreshCw,
} from 'lucide-react'
import {
  type Model,
  type Style,
  type Demo,
  attachField,
  clamp,
  demoIds,
  dist,
  getDemo,
  home,
  meters,
  regions,
  titles,
  trimmed,
  accent,
} from './model.ts'
import { boundsFor, fetchTerrain } from './terrain.ts'
import ParseWorker from './parse.worker.ts?worker&inline'
import { Relief } from './relief.ts'
import { Stage, type L } from './Stage.tsx'
import { Notes } from './Notes.tsx'
import { within, type Note } from './notes.ts'
import { Graph, Profile } from './Profile.tsx'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import { encodeProject, decodeProject } from './project.ts'
import { Files } from './Files.tsx'
import { routeFile, saveLocal } from './gpxOut.ts'
import './ui.css'
const Analysis = lazy(() => import('./Analysis.tsx'))
const Compare = lazy(() => import('./Compare.tsx'))
const Exporter = lazy(() => import('./Export.tsx'))
const repo = 'https://github.com/escapist001/ridgecut'
const styles: Style[] = ['natural', 'atlas', 'ink']
const relief = new Relief()
const colors = [accent, '#1479ec', '#9e39c4', '#00846a']
type Action =
  | 'files'
  | 'analysis'
  | 'compare'
  | 'notes'
  | 'routes'
  | 'edit'
  | 'help'
  | 'trim'
  | 'style'
  | 'terrain'
  | 'export'
type Clip = [number, number]
function Modal({
  title,
  close,
  children,
  l,
  analysis = false,
  wide = false,
  locked = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  l: L
  analysis?: boolean
  wide?: boolean
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    const origin = document.activeElement
    d.showModal()
    return () => {
      d.close()
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      className={analysis ? 'analysisPanel' : wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !locked) close()
      }}
    >
      <section className="inside">
        <div className="modal-head">
          <h2 id="modal-title">{title}</h2>
          <button className="close" aria-label={l('Закрыть', 'Close')} disabled={locked} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  )
}

function App() {
  const [en, english] = useState(() => !navigator.language.toLowerCase().startsWith('ru'))
  const l: L = (ru, eng) => (en ? eng : ru)
  const [full, load] = useState<Model>()
  const [model, show] = useState<Model>()
  const [name, rename] = useState('')
  const [t, seek] = useState(0.39)
  const [playing, play] = useState(false)
  const [speed, rate] = useState(1)
  const [cam, move] = useState(home)
  const [theme, paint] = useState<Style>(() => {
    const look = new URLSearchParams(location.search).get('look')
    return look === 'atlas' || look === 'ink' ? look : 'natural'
  })
  const [line, color] = useState(accent)
  const [high, elevate] = useState(1)
  const [requestedSplits] = useState(() => new URLSearchParams(location.search).get('view') === 'splits')
  const initialAnalysis = useRef(requestedSplits)
  const [modal, open] = useState<Action>()
  const [clip, cut] = useState<Clip>([0, 1])
  const [places, setPlaces] = useState<Note[]>([])
  const notes = useMemo(() => within(places, clip, full?.track), [places, clip, full])
  const [draft, adjust] = useState<Clip>([0, 1])
  const [ready, setReady] = useState(false)
  const [focus, focusMode] = useState(false)
  const [error, warn] = useState('')
  const [loading, busy] = useState(false)
  const [progress, report] = useState(-1)
  const [locked, lock] = useState(false)
  const [drop, dragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const parser = useRef<Worker | null>(null)
  const cached = useRef<{
    range: Clip
    field: NonNullable<Model['field']>
  } | null>(null)
  const heading = name || (model?.demo ? titles[model.demo][en ? 1 : 0] : (model?.track.name ?? ''))
  const labels = {
    files: l('Проект', 'Project'),
    analysis: l('Разбор маршрута', 'Route breakdown'),
    compare: l('Сравнить маршруты', 'Compare routes'),
    notes: l('Отметки', 'Places'),
    routes: l('Маршруты', 'Routes'),
    style: l('Вид карты', 'Map style'),
    trim: l('Обрезать трек', 'Trim track'),
    help: l('Как пользоваться', 'Using Ridgecut'),
    edit: l('Название', 'Title'),
    terrain: l('Загрузить рельеф', 'Load terrain'),
    export: l('Экспорт', 'Export'),
  }
  const themeName = {
    natural: l('Рельеф', 'Terrain'),
    atlas: l('Атлас', 'Atlas'),
    ink: l('Ночь', 'Night'),
  }
  function pause() {
    play(false)
  }
  function close() {
    controller.current?.abort()
    report(-1)
    open(undefined)
    warn('')
  }
  function panel(which: Action) {
    pause()
    warn('')
    if (which === 'trim') adjust(clip)
    open(which)
  }
  function reset(next: Model) {
    setPlaces([])
    cached.current = null
    load(next)
    show(next)
    cut([0, 1])
    seek(0.39)
    rename('')
    move(home)
    elevate(1)
    setReady(false)
    focusMode(false)
    busy(false)
    pause()
    close()
  }
  async function pick(id: Demo) {
    const k = ++request.current
    parser.current?.terminate()
    pause()
    close()
    busy(true)
    try {
      const next = await getDemo(id)
      if (request.current !== k) return
      if (model?.demo === id && model === full) {
        move(home)
        seek(0.39)
        rename('')
        busy(false)
        return
      }
      reset(next)
    } catch {
      if (k === request.current) {
        warn(
          l(
            'Не удалось открыть пример. Проверь соединение и попробуй снова.',
            'Could not load the demo. Check your connection.',
          ),
        )
        busy(false)
      }
    }
  }
  function saveProject() {
    if (!full) return
    try {
      const data = encodeProject({
        full,
        places,
        name,
        clip,
        cam,
        theme,
        line,
        high,
        t,
        speed,
        cached: cached.current ?? undefined,
      })
      saveLocal(data, 'map.ridgecut')
      close()
    } catch {
      warn(
        l(
          'Не удалось сохранить проект. Попробуй скачать участок GPX.',
          'Cannot save project. Try saving a GPX section.',
        ),
      )
    }
  }
  async function importGPX(file?: File) {
    if (!file || locked) return
    close()
    pause()
    const k = ++request.current
    parser.current?.terminate()
    if (/\.ridgecut$/i.test(file.name)) {
      busy(true)
      try {
        const doc = await decodeProject(file)
        if (k !== request.current) return
        const current = section(doc.full, doc.clip, doc.cached)
        reset(doc.full)
        cached.current = doc.cached ?? null
        show(current)
        cut(doc.clip)
        setPlaces(doc.places)
        rename(doc.name)
        seek(doc.t)
        move(doc.cam)
        paint(doc.theme)
        color(doc.line)
        elevate(doc.high)
        rate(doc.speed)
      } catch {
        if (k === request.current) {
          busy(false)
          warn(
            l(
              'Не удалось открыть проект. Выбери целый файл .ridgecut до 8 МиБ.',
              'Choose an intact .ridgecut file up to 8 MiB.',
            ),
          )
        }
      }
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      busy(false)
      warn(l('Выбери GPX до 12 МиБ.', 'Choose a GPX file up to 12 MiB.'))
      return
    }
    busy(true)
    const fail = (msg?: string) => {
      if (k !== request.current) return
      parser.current?.terminate()
      busy(false)
      warn(
        en
          ? 'Unable to read this GPX. Use a valid GPX track or route with at most 100,000 points.'
          : msg || 'Не удалось открыть GPX. Проверь формат файла.',
      )
    }
    try {
      const xml = await file.text()
      if (k !== request.current) return
      const worker = (parser.current = new ParseWorker())
      worker.onmessage = ({ data }) => {
        if (k !== request.current) return
        worker.terminate()
        if (data.error || !data.track) {
          fail(data.error)
          return
        }
        const track = data.track
        track.name = track.name === 'Маршрут GPX' ? 'GPX' : track.name.slice(0, 60)
        reset({ track })
      }
      worker.onerror = () => fail()
      worker.postMessage({ id: k, xml })
    } catch {
      fail()
    }
  }
  async function getField() {
    if (!full || progress >= 0) return
    warn('')
    report(0)
    const ctrl = (controller.current = new AbortController())
    try {
      const field = await fetchTerrain(boundsFor((model ?? full).track.points), ctrl.signal, report)
      if (ctrl.signal.aborted) return
      const next = attachField(model ?? full, field)
      cached.current = { range: clip, field }
      if (!cropped) load(next)
      show(next)
      move(home)
      setReady(false)
      close()
    } catch (e) {
      if (ctrl.signal.aborted) return
      warn(
        e instanceof RangeError
          ? l(
              'Нужен участок короче 250 км вне полярных широт. Обрежь трек или оставь профиль.',
              'Use a section under 250 km outside the poles or keep the profile.',
            )
          : l(
              'Тайлы высоты недоступны. Можно повторить запрос или оставить профиль.',
              'Terrain tiles unavailable. Retry or keep the profile.',
            ),
      )
      report(-1)
    }
  }
  function section(
    original: Model,
    range: Clip,
    area?: { range: Clip; field: NonNullable<Model['field']> } | null,
  ) {
    const pending = trimmed(original, ...range)
    return !pending.field && area && area.range[0] <= range[0] && area.range[1] >= range[1]
      ? attachField(pending, area.field)
      : pending
  }
  function applyTrim(range: Clip) {
    if (!full) return
    try {
      const result = section(full, range, cached.current)
      cut(range)
      show(result)
      seek(0)
      pause()
      close()
    } catch {
      warn(
        l(
          'В этом участке нет линии. Раздвинь границы.',
          'No continuous route in this range. Widen your selection.',
        ),
      )
    }
  }
  useEffect(() => {
    const scene = new URLSearchParams(location.search).get('scene')
    void pick(demoIds.find((id) => id === scene) ?? 'alps')
    return () => relief.dispose()
  }, [])
  useEffect(() => {
    if (!model) return
    if (initialAnalysis.current && (modal || !model.demo)) initialAnalysis.current = false
    if (initialAnalysis.current && ready && !loading) {
      initialAnalysis.current = false
      panel('analysis')
      return
    }
    // В ссылку попадают только готовые демонстрации и палитра.
    // Для своего GPX возвращаем чистый адрес студии.
    const params = new URLSearchParams()
    if (model.demo && model.demo !== 'alps') params.set('scene', model.demo)
    if (model.demo && theme !== 'natural') params.set('look', theme)
    if (model.demo && (modal === 'analysis' || initialAnalysis.current)) params.set('view', 'splits')
    const next = location.pathname + (params.size ? '?' + params : '')
    if (next !== location.pathname + location.search) history.replaceState(null, '', next)
  }, [model, theme, modal, ready, loading])
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'ru'
  }, [en])
  useEffect(() => {
    if (!playing) return
    let frame = 0,
      prev = performance.now(),
      p = t >= 1 ? 0 : t
    const run = (now: number) => {
      p = clamp(p + (Math.min(now - prev, 100) * speed) / 20000)
      prev = now
      seek(p)
      if (p >= 1) pause()
      else frame = requestAnimationFrame(run)
    }
    frame = requestAnimationFrame(run)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (modal || e.defaultPrevented) return
      if (e.key === 'Escape') {
        focusMode(false)
        warn('')
      }
      if (
        e.code === 'Space' &&
        ready &&
        !e.repeat &&
        !(e.target as HTMLElement).closest('button,input,select,a')
      ) {
        e.preventDefault()
        play((p) => !p)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [modal, ready])
  const track = model?.track
  const cropped = clip[0] > 0 || clip[1] < 1
  const upload = (
    <button
      className="import secondary"
      aria-label={l('Загрузить GPX', 'Import GPX')}
      onClick={() => input.current?.click()}
    >
      <Upload />
      <span>{l('Загрузить ', 'Import ')}GPX</span>
    </button>
  )
  const alert = error ? (
    <div className="alert" role="alert">
      {error}
      <button onClick={() => warn('')} aria-label={l('Закрыть', 'Dismiss')}>
        <X />
      </button>
    </div>
  ) : null
  return (
    <div
      className={'editor ' + (focus ? 'is-focus' : '')}
      onDragOver={(e) => {
        e.preventDefault()
        if (!locked && !modal) dragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) dragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragging(false)
        if (!modal) void importGPX(e.dataTransfer.files[0])
      }}
    >
      <input
        type="file"
        ref={input}
        hidden
        accept=".ridgecut,.gpx,application/gpx+xml,application/xml,text/xml"
        onChange={(e) => {
          void importGPX(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      {!focus && (
        <header>
          <button
            className="brand"
            disabled={!model || loading}
            aria-haspopup="dialog"
            aria-label={labels.files}
            title={labels.files}
            onClick={() => panel('files')}
          >
            <svg viewBox="0 0 46 34" fill="currentColor" aria-hidden="true">
              <path d="M0 32 18 2l5 8-13 22zM15 32 31 6l15 26H35l-4-8-5 8z" />
              <path d="m10 32 13-22 3 5-10 17z" fill="#ff4919" />
            </svg>
            <span>Ridgecut</span>
            <ChevronDown className="openFiles" />
          </button>
          <div className="menu">
            <button
              disabled={!model || loading}
              className="compareShortcut"
              aria-label={labels.compare}
              title={labels.compare}
              onClick={() => panel('compare')}
            >
              <ChartSpline />
              <span>{l('Сравнить', 'Compare')}</span>
            </button>
            <button className="help" title={labels.help} onClick={() => panel('help')}>
              <HelpCircle />
            </button>
            <button className="lang" onClick={() => english(!en)}>
              {en ? 'RU' : 'EN'}
            </button>
            <div className="separator" />
            {upload}
            <button className="primary output" disabled={!ready || loading} onClick={() => panel('export')}>
              {labels.export}
              <ArrowUpRight />
            </button>
          </div>
        </header>
      )}
      <main>
        <div className="scene">
          {model && track ? (
            <>
              <Stage
                {...{
                  notes,
                  model,
                  theme,
                  cam,
                  move,
                  t,
                  l,
                  en,
                  ready,
                  setReady,
                  line,
                  high,
                  focus,
                }}
                view={relief}
                toggleFocus={() => focusMode(!focus)}
                onError={() =>
                  warn(
                    l(
                      'Ошибка построения рельефа. Выбери другой стиль.',
                      'Could not render terrain. Try another style.',
                    ),
                  )
                }
              />
              {!focus && (
                <>
                  <aside className="info">
                    <div className="kicker">
                      <i />
                      {model.demo ? regions[model.demo][en ? 1 : 0] : l('Свой трек', 'Your track')}
                      {model.demo && <small>{l('Демо', 'Demo')}</small>}
                    </div>
                    <div className="name">
                      <button
                        className="choose"
                        aria-label={l('Выбрать маршрут', 'Select route')}
                        onClick={() => panel('routes')}
                      >
                        <h1>{heading}</h1>
                        <ChevronDown />
                      </button>
                      <button
                        className="edit"
                        aria-label={labels.edit}
                        title={labels.edit}
                        onClick={() => panel('edit')}
                      >
                        <Pencil />
                      </button>
                    </div>
                    <dl>
                      {[
                        [<Route />, l('Дистанция', 'Distance'), dist(track.distance, en)],
                        [
                          <TrendingUp />,
                          l('Набор высоты', 'Ascent'),
                          track.hasElevation ? meters(track.ascent, en) : '—',
                        ],
                        [
                          <TrendingDown />,
                          l('Спуск', 'Descent'),
                          track.hasElevation ? meters(track.descent, en) : '—',
                        ],
                      ].map(([icon, label, value]) => {
                        const parts = String(value).split(' ')
                        return (
                          <div key={String(label)}>
                            <dt>
                              {icon}
                              {label}
                            </dt>
                            <dd>
                              {parts[0]} <span>{parts[1]}</span>
                            </dd>
                          </div>
                        )
                      })}
                    </dl>
                    <button
                      className="inspectTrail"
                      aria-haspopup="dialog"
                      aria-label={labels.analysis}
                      disabled={!ready || loading}
                      onClick={() => panel('analysis')}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.7"
                        strokeLinecap="round"
                      >
                        <path d="M2 14v3m5-9v9m5-14v14m5-6v6m5-10v10" />
                      </svg>
                      <span>{l('Отрезки', 'Splits')}</span>
                      <ArrowUpRight />
                    </button>
                    {!model.field && (
                      <button className="field secondary" onClick={() => panel('terrain')}>
                        <Mountain />
                        {labels.terrain}
                      </button>
                    )}
                  </aside>
                  <div className="themes">
                    <button className="look" aria-label={labels.style} onClick={() => panel('style')}>
                      <span className={'swatch ' + theme} />
                      {themeName[theme]}
                      <SlidersHorizontal />
                    </button>
                  </div>
                  <button className="credit" onClick={() => panel('help')}>
                    {model.field
                      ? 'Mapzen · ' + (model.demo === 'alps' ? 'Copernicus / USGS' : 'USGS')
                      : 'GPX'}{' '}
                    <span>ⓘ</span>
                  </button>
                </>
              )}
            </>
          ) : (
            !loading && (
              <button className="primary retry" onClick={() => pick('alps')}>
                <RefreshCw />
                {l('Попробовать снова', 'Retry')}
              </button>
            )
          )}
          {loading && (
            <div className="loading" role="status">
              {l('Читаю маршрут…', 'Reading route…')}
            </div>
          )}
          {!modal && alert}
        </div>
        {!focus && track && (
          <Profile
            {...{ track, t, en, l, playing, speed, line }}
            notes={notes}
            onNotes={() => panel('notes')}
            toggle={() => play((v) => !v)}
            change={(p) => {
              pause()
              seek(p)
            }}
            cycle={() => rate(speed === 1 ? 2 : speed === 2 ? 4 : speed === 4 ? 0.5 : 1)}
            trim={() => panel('trim')}
            restore={cropped ? () => applyTrim([0, 1]) : undefined}
          />
        )}
      </main>
      {drop && (
        <div className="drop">
          <Upload />
          {l('Отпусти GPX или .ridgecut здесь', 'Drop a GPX or .ridgecut file here')}
        </div>
      )}
      {modal && model && track && full && (
        <Modal
          title={labels[modal]}
          analysis={modal === 'analysis'}
          close={close}
          l={l}
          wide={modal === 'export' || modal === 'compare'}
          locked={locked}
        >
          {modal === 'files' && (
            <Files
              l={l}
              extent={dist(track.distance, en)}
              read={() => input.current?.click()}
              save={saveProject}
              share={() => {
                saveLocal(routeFile(track), 'route.gpx')
                close()
              }}
              compare={() => panel('compare')}
              help={() => panel('help')}
            />
          )}
          {modal === 'analysis' && (
            <Suspense fallback={<p role="status">{l('Считаю перепады…', 'Measuring elevation…')}</p>}>
              <Analysis
                {...{ model, heading, l, en, cam, high, theme, t }}
                view={relief}
                locate={(position, nextCamera) => {
                  seek(position)
                  move(nextCamera)
                  close()
                }}
              />
            </Suspense>
          )}
          {modal === 'compare' && (
            <Suspense fallback={<p>…</p>}>
              <Compare {...{ model, heading, l, en }} />
            </Suspense>
          )}
          {modal === 'routes' && (
            <>
              <div className="route-list">
                {demoIds.map((id) => (
                  <button key={id} onClick={() => pick(id)}>
                    <span className={'preview ' + id} />
                    <span>
                      <b>{titles[id][en ? 1 : 0]}</b>
                      <small>{regions[id][en ? 1 : 0]}</small>
                    </span>
                    {model.demo === id && <Check />}
                  </button>
                ))}
              </div>
              <p>
                {l(
                  'Демонстрационные линии придуманы для этих моделей. Для навигации они не подходят.',
                  'The illustrated routes are fictional and unsuitable for navigation.',
                )}
              </p>
              {upload}
              <button className="secondary" onClick={() => panel('compare')}>
                <ChartSpline />
                {labels.compare}
              </button>
              <a className="sample" href="./sample.gpx" download>
                <ArrowDownToLine />
                {l('Скачать пример GPX', 'Download sample GPX')}
              </a>
            </>
          )}
          {modal === 'notes' && (
            <Notes
              {...{ t, clip, en, l, close }}
              track={full.track}
              go={seek}
              notes={places}
              set={setPlaces}
            />
          )}
          {modal === 'edit' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                rename(String(new FormData(e.currentTarget).get('name')).trim().slice(0, 60))
                close()
              }}
            >
              <label>
                {l('На карте и в экспорте', 'On the map and exports')}
                <input type="text" name="name" defaultValue={heading} maxLength={60} required />
              </label>
              <div className="row">
                <button
                  className="secondary"
                  type="button"
                  onClick={() => {
                    rename('')
                    close()
                  }}
                >
                  {l('Исходное', 'Original')}
                </button>
                <button className="primary">{l('Сохранить', 'Save')}</button>
              </div>
            </form>
          )}
          {modal === 'trim' && (
            <>
              <p>
                {l(
                  'Оставь только ту часть пути, которую хочешь показать. Расстояние и высоты пересчитаются. Исходный GPX останется прежним.',
                  'Keep only the stretch you want to show. The stats will update. The original GPX stays intact.',
                )}
              </p>
              <Graph track={full.track} from={draft[0]} to={draft[1]} en={en} line={line} t={0} />
              {draft.map((p, i) => {
                const label = i ? l('Конец', 'End') : l('Начало', 'Start')
                return (
                  <label key={i}>
                    <span>
                      {label}
                      <b>{dist(p * full.track.distance, en)}</b>
                    </span>
                    <input
                      aria-label={label}
                      type="range"
                      min="0"
                      max="1000"
                      value={Math.round(1000 * p)}
                      onChange={(e) => {
                        const v = e.currentTarget.valueAsNumber / 1000
                        adjust(
                          i
                            ? [draft[0], Math.max(draft[0] + 0.01, v)]
                            : [Math.min(draft[1] - 0.01, v), draft[1]],
                        )
                      }}
                    />
                  </label>
                )
              })}
              <div className="row">
                <span>
                  {l('Останется', 'Keep')} <b>{dist((draft[1] - draft[0]) * full.track.distance, en)}</b>
                </span>
                <button className="primary" onClick={() => applyTrim(draft)}>
                  {l('Применить', 'Apply')}
                </button>
              </div>
            </>
          )}
          {modal === 'terrain' && (
            <>
              <p>
                {l(
                  'Для рельефа нужны тайлы высот. Сервер Amazon S3 получит номера участков карты вокруг трека и твой IP-адрес. GPX останется в браузере.',
                  'Elevation tiles come from Amazon S3. It will see your IP and the map area around your track. Your GPX stays in this browser.',
                )}
              </p>
              <p>
                {l(
                  'Размер области до 250 км. Можно продолжить без рельефа.',
                  'Areas up to 250 km. You can also stay in profile mode.',
                )}
              </p>
              {progress >= 0 && <progress value={progress} max="1" />}
              <div className="row">
                <button className="secondary" onClick={close}>
                  {l('Отмена', 'Cancel')}
                </button>
                <button className="primary" onClick={getField} disabled={progress >= 0}>
                  {l('Получить высоты', 'Fetch elevations')}
                </button>
              </div>
            </>
          )}
          {modal === 'style' && (
            <>
              <div className="styles">
                {styles.map((id) => (
                  <button key={id} aria-pressed={id === theme} onClick={() => paint(id)}>
                    <span className={'swatch ' + id} />
                    {themeName[id]}
                  </button>
                ))}
              </div>
              <h3>{l('Цвет линии', 'Trail color')}</h3>
              <div className="colors">
                {colors.map((c, i) => (
                  <button
                    key={c}
                    aria-pressed={line === c}
                    aria-label={
                      [
                        l('Оранжевый', 'Orange'),
                        l('Синий', 'Blue'),
                        l('Фиолетовый', 'Violet'),
                        l('Зелёный', 'Green'),
                      ][i]
                    }
                    onClick={() => color(c)}
                  >
                    <i style={{ background: c }} />
                  </button>
                ))}
                <label className="customTrail">
                  <input
                    type="color"
                    value={line}
                    onChange={(e) => color(e.currentTarget.value)}
                    aria-label={l('Свой цвет', 'Custom color')}
                  />
                </label>
              </div>
              <label>
                <span>
                  {l('Высота рельефа', 'Vertical scale')}
                  <b>{high.toFixed(1)}×</b>
                </span>
                <input
                  type="range"
                  min=".5"
                  max="1.7"
                  step=".1"
                  value={high}
                  onChange={(e) => elevate(e.currentTarget.valueAsNumber)}
                />
              </label>
              <div className="row">
                <button
                  className="secondary"
                  onClick={() => {
                    paint('natural')
                    color(accent)
                    elevate(1)
                  }}
                >
                  {l('Сбросить', 'Reset')}
                </button>
                <button className="primary" onClick={close}>
                  {l('Готово', 'Done')}
                </button>
              </div>
            </>
          )}
          {modal === 'help' && (
            <>
              <h3>
                <Layers3 />
                {l('Карта и профиль', 'Map and profile')}
              </h3>
              <p>
                {l(
                  'Поверни модель мышью или пальцем. Приблизь колёсиком или двумя пальцами. Двойное нажатие вернёт исходный ракурс. На клавиатуре работают стрелки, +, − и пробел.',
                  'Drag to orbit. Pinch or scroll to zoom. Double tap to reset. Use arrows, +, − and space on a keyboard.',
                )}
              </p>
              <p>
                {l(
                  'Нажми на название, чтобы выбрать демо. Примеры вымышлены. График отражает пройденное расстояние. Высоты на модели усилены для наглядности.',
                  'Click the title to try a fictional demo. The profile follows distance. Relief is exaggerated for readability.',
                )}
              </p>
              <p>
                {l(
                  'Нажми на логотип Ridgecut, чтобы сохранить проект, открыть его снова или скачать GPX выбранного участка. Перезагрузка страницы сбрасывает правки.',
                  'Use the Ridgecut menu to save or reopen a project, or download the visible GPX section. Reloading clears your edits.',
                )}
              </p>
              <h3>
                <ShieldCheck />
                {l('Перед публикацией', 'Before sharing')}
              </h3>
              <p>
                {l(
                  'Файл обрабатывается в этой вкладке. Обрежь личные участки и проверь название. По форме рельефа всё ещё можно узнать место.',
                  'Files stay in this tab. Trim private segments and check the title. The landscape may still identify a location.',
                )}
              </p>
              <p>
                {l(
                  'Размер GPX до 12 МиБ, до 100 000 точек. Для навигации используй проверенные карты.',
                  'GPX up to 12 MiB and 100,000 points. Use verified maps for navigation.',
                )}
              </p>
              <div className="row">
                <a href={repo} target="_blank" rel="noreferrer">
                  GitHub ↗
                </a>
                <a href={repo + '/blob/main/CREDITS.md'} target="_blank" rel="noreferrer">
                  Mapzen · Copernicus · USGS ↗
                </a>
              </div>
            </>
          )}
          {modal === 'export' && (
            <Suspense fallback={<p>…</p>}>
              <Exporter
                {...{
                  notes,
                  model,
                  heading,
                  cam,
                  high,
                  line,
                  en,
                  l,
                  theme,
                  t,
                  locked,
                  lock,
                }}
                view={relief}
              />
            </Suspense>
          )}
          {alert}
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
