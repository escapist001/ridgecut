import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
  canEncodeVideo,
} from 'mediabunny'

type Video = { blob: Blob; ext: 'mp4' | 'webm' }
const fps = 24
const quality = new Quality('high')

function unavailable() {
  const message = document.documentElement.lang.startsWith('ru')
    ? 'Браузер не может записать видео. Попробуй открыть проект в последней версии Chrome.'
    : 'This browser cannot record video. Try opening the project in a recent version of Chrome.'
  return new DOMException(message, 'NotSupportedError')
}

// В браузерах без WebCodecs остаётся запись в реальном времени. Отсчёт
// ведём от начала ролика, чтобы задержки отрисовки не накапливались.
async function recordStream(
  canvas: HTMLCanvasElement,
  frames: number,
  draw: (frame: number) => void,
  signal: AbortSignal,
): Promise<Video> {
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) throw unavailable()
  const mimeType = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8'].find(
    (type) => MediaRecorder.isTypeSupported(type),
  )
  if (!mimeType) throw unavailable()
  // Частоту уже задаёт цикл ниже. Повторный лимит в captureStream(24)
  // отбрасывает кадр, если таймер браузера сработал чуть раньше срока.
  const stream = canvas.captureStream()
  let recorder: MediaRecorder | undefined
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 })
    const chunks: Blob[] = []
    let failed = false
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data)
    }
    const stopped = new Promise<void>((resolve) => {
      recorder!.onstop = () => resolve()
      recorder!.onerror = () => {
        failed = true
        resolve()
      }
    })
    recorder.start()
    const started = performance.now()
    for (let i = 0; i < frames; i++) {
      if (failed || recorder.state === 'inactive') throw unavailable()
      draw(i)
      const wait = started + ((i + 1) * 1000) / fps - performance.now()
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, wait)))
    }
    signal.throwIfAborted()
    recorder.stop()
    await stopped
    signal.throwIfAborted()
    if (failed || !chunks.length) throw unavailable()
    const ext = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm'
    return { blob: new Blob(chunks, { type: 'video/' + ext }), ext }
  } finally {
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    stream.getTracks().forEach((track) => track.stop())
  }
}

export async function recordVideo(
  canvas: HTMLCanvasElement,
  render: (fraction: number) => void,
  duration: number,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<Video> {
  signal.throwIfAborted()
  if (!Number.isFinite(duration) || duration <= 0 || duration > 24) throw new RangeError('Invalid duration')
  if (!canvas.width || !canvas.height) throw new RangeError('Invalid video dimensions')
  const frames = Math.max(1, Math.round(duration * fps))
  function draw(index: number) {
    signal.throwIfAborted()
    onProgress(index / frames)
    signal.throwIfAborted()
    render(index / Math.max(1, frames - 1))
  }

  if (typeof VideoEncoder !== 'undefined') {
    const config = { width: canvas.width, height: canvas.height, quality, frameRate: fps }
    for (const codec of ['avc', 'vp9'] as const) {
      if (codec === 'avc' && (canvas.width % 2 || canvas.height % 2)) continue
      const supported = await canEncodeVideo(codec, config).catch(() => false)
      signal.throwIfAborted()
      if (!supported) continue
      const target = new BufferTarget()
      const format = codec === 'avc' ? new Mp4OutputFormat() : new WebMOutputFormat()
      const output = new Output({ target, format })
      const source = new CanvasSource(canvas, { codec, quality, latencyMode: 'quality' })
      output.addVideoTrack(source, { frameRate: fps })
      const cancel = () => {
        void output.cancel().catch(() => {})
      }
      signal.addEventListener('abort', cancel, { once: true })
      let encoded = false,
        drawing = false
      try {
        await output.start()
        // Время кадра определяется его номером. Даже на медленной видеокарте
        // кодировщик получит все 24 кадра каждой секунды без пропусков.
        for (let i = 0; i < frames; i++) {
          drawing = true
          draw(i)
          drawing = false
          await source.add(i / fps, 1 / fps)
          encoded = true
        }
        signal.throwIfAborted()
        await output.finalize()
        signal.throwIfAborted()
        if (!target.buffer?.byteLength) throw unavailable()
        onProgress(1)
        const ext = codec === 'avc' ? 'mp4' : 'webm'
        return { blob: new Blob([target.buffer], { type: 'video/' + ext }), ext }
      } catch (error) {
        if (output.state !== 'finalized') await output.cancel()
        signal.throwIfAborted()
        if (!encoded && !drawing) continue
        throw error
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    }
  }
  const result = await recordStream(canvas, frames, draw, signal)
  onProgress(1)
  return result
}
