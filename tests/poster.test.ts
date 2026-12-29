import assert from 'node:assert/strict'
import test from 'node:test'
import { home, type Model } from '../src/model.ts'
import { compose, designs, dimensions, type Format, type PosterProps } from '../src/poster.ts'
import { makeTrack } from '../src/track.ts'

test('poster and video dimensions retain the selected ratio and use even pixels', () => {
  const formats: [Format, number, number][] = [
    ['4:5', 1080, 1350],
    ['1:1', 1080, 1080],
    ['9:16', 1080, 1920],
    ['16:9', 1920, 1080],
  ]
  for (const [format, width, height] of formats) {
    assert.deepEqual(dimensions(format, true), { width, height })
    assert.deepEqual(dimensions(format), { width: width * 2, height: height * 2 })
  }
})

const model: Model = {
  track: makeTrack('Private file name', [
    { lat: 44, lon: 9, ele: 20 },
    { lat: 44.01, lon: 9, ele: 45 },
  ]),
  field: { size: 2, north: 44.01, south: 44, east: 9.1, west: 8.9, heights: new Int16Array([0, 5, 10, 20]) },
  demo: 'alps',
}

// Сверяем строки, попавшие в кадр, независимо от системного шрифта и WebGL.
function recorder() {
  const text: string[] = []
  const ctx = {
    fillText: (value: string) => text.push(value),
    measureText: (value: string) => ({ width: value.length * 60 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    save() {},
    restore() {},
    translate() {},
    fillRect() {},
    scale() {},
    fill() {},
    beginPath() {},
    arc() {},
    resetTransform() {},
    strokeRect() {},
    stroke() {},
    rect() {},
    clip() {},
  }
  const props: PosterProps = {
    heading: 'Summit',
    model,
    notes: [
      { at: 0.2, title: 'Lake' },
      { at: 0.6, title: 'Saddle' },
      { at: 1, title: 'Peak' },
    ],
    cam: home,
    high: 1,
    line: '#ff4919',
    theme: 'natural',
    en: true,
    view: { flat: false, draw() {} },
  }
  const canvas = { ...dimensions('4:5'), getContext: () => ctx } as unknown as HTMLCanvasElement
  return { canvas, props, text }
}

test('all layouts print explicit captions and credits, and reveal places in travel order', (t) => {
  class Path {
    moveTo() {}
    lineTo() {}
  }
  const original = globalThis.Path2D
  globalThis.Path2D = Path as unknown as typeof Path2D
  t.after(() => {
    if (original) globalThis.Path2D = original
    else Reflect.deleteProperty(globalThis, 'Path2D')
  })
  for (const design of designs) {
    const { canvas, props, text } = recorder()
    const print = { ...props, design, byline: '  Test byline  ' }
    compose(canvas, print, false, false)(1)
    const labels = text.join(' ')
    assert.match(labels, /Summit/i)
    assert.match(labels, /Lake.*Saddle.*Peak/)
    assert.match(labels, /Copernicus EU-DEM · Mapzen/)
    assert.ok(text.includes('Test byline'))
    assert.doesNotMatch(labels, /Private file name/)
    const frame = compose(canvas, { ...props, design, model: { track: model.track } }, true, true)
    for (const [progress, expected] of [
      [0, []],
      [0.4, ['1 · Lake']],
      [0.8, ['2 · Saddle']],
      [1, ['3 · Peak']],
    ] as const) {
      text.length = 0
      frame(progress)
      assert.deepEqual(
        text.filter((s) => /^\d · /.test(s)),
        expected,
      )
      assert.ok(text.includes('GPX'))
      assert.doesNotMatch(text.join(' '), /Test byline|Private file name|Mapzen/)
    }
  }
})
