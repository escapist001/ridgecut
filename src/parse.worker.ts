import { parseGPX } from './track.ts'

self.addEventListener('message', ({ data }: MessageEvent<{ id: number; xml: string }>) => {
  const { id, xml } = data
  try {
    self.postMessage({ id, track: parseGPX(xml) })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : 'Не удалось прочитать GPX.' })
  }
})
