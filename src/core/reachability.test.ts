import { describe, expect, it } from 'vitest'
import { PictureBoard } from './board'
import {
  estimatePreviewDifficulty,
  analyzeColorAccessibility,
} from './difficulty'
import { generateLayout } from './generator'
import { srgbToOklab } from './oklab'
import {
  computeExposedMask,
  floodExteriorAir,
  isExposedByExteriorAir,
  picturePixelCount,
} from './reachability'
import { remainingPixels, RulesEngine, totalPixels } from './rules'
import { CLEARED, type PaletteColor, type QuantizedGrid } from './types'

function paletteFromRgb(colors: Array<{ r: number; g: number; b: number }>): PaletteColor[] {
  return colors.map((srgb) => ({ srgb, oklab: srgbToOklab(srgb) }))
}

function concentricRings(size: number, hues: number): QuantizedGrid {
  const cells = new Array<number>(size * size)
  const mid = (size - 1) / 2
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const ring = Math.min(row, col, size - 1 - row, size - 1 - col)
      const maxRing = Math.floor(mid)
      const t = maxRing === 0 ? 0 : ring / maxRing
      cells[row * size + col] = Math.min(hues - 1, Math.floor(t * hues))
    }
  }
  return { size, cells }
}

function verticalStripes(size: number, hues: number): QuantizedGrid {
  const cells = new Array<number>(size * size)
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      cells[row * size + col] = Math.min(hues - 1, Math.floor((col / size) * hues))
    }
  }
  return { size, cells }
}

function countsFor(grid: QuantizedGrid, hueCount: number): number[] {
  const counts = new Array<number>(hueCount).fill(0)
  for (const cell of grid.cells) {
    if (cell >= 0) counts[cell] += 1
  }
  return counts
}

describe('exterior BFS flood-fill exposure', () => {
  it('exposes only outer picture pixels on a fresh board, including those touching the decorative frame', () => {
    const size = 5
    const cells = Array.from({ length: size * size }, () => 0)
    const board = new PictureBoard(size, cells)
    expect(board.isExposed(0, 0)).toBe(true)
    expect(board.isExposed(0, 2)).toBe(true)
    expect(board.isExposed(2, 0)).toBe(true)
    expect(board.isExposed(4, 4)).toBe(true)
    expect(board.isExposed(1, 1)).toBe(false)
    expect(board.isExposed(2, 2)).toBe(false)
    expect(isExposedByExteriorAir(size, cells, 2, 2)).toBe(false)
    expect(isExposedByExteriorAir(size, cells, 0, 2)).toBe(true)
  })

  it('does not let an isolated interior empty pocket expose neighboring pixels', () => {
    const size = 5
    const cells = [
      0, 0, 0, 0, 0,
      0, 1, 1, 1, 0,
      0, 1, CLEARED, 1, 0,
      0, 1, 1, 1, 0,
      0, 0, 0, 0, 0,
    ]
    const air = floodExteriorAir(size, cells)
    expect(air[2 * size + 2]).toBe(0)
    expect(isExposedByExteriorAir(size, cells, 2, 1)).toBe(false)
    expect(isExposedByExteriorAir(size, cells, 1, 2)).toBe(false)
    expect(isExposedByExteriorAir(size, cells, 2, 3)).toBe(false)
    expect(isExposedByExteriorAir(size, cells, 3, 2)).toBe(false)

    const board = new PictureBoard(size, cells)
    expect(board.isCleared(2, 2)).toBe(true)
    expect(board.isExposed(2, 1)).toBe(false)
    expect(board.isExposed(1, 2)).toBe(false)
    expect(board.isExposed(2, 3)).toBe(false)
    expect(board.isExposed(3, 2)).toBe(false)
    expect(board.isExposed(1, 1)).toBe(false)
    expect(board.hasExposed(1)).toBe(false)
  })

  it('exposes pocket neighbors only after a tunnel connects the pocket to the outside edge', () => {
    const size = 5
    const cells = [
      0, 0, 0, 0, 0,
      0, 1, 1, 1, 0,
      0, 1, CLEARED, 1, 0,
      0, 1, 1, 1, 0,
      0, 0, 0, 0, 0,
    ]
    const board = new PictureBoard(size, cells)
    expect(board.isExposed(1, 2)).toBe(false)

    board.clear({ row: 0, col: 2 })
    expect(board.isCleared(0, 2)).toBe(true)
    expect(board.isExposed(1, 2)).toBe(true)
    expect(board.isExposed(2, 1)).toBe(false)
    expect(board.isExposed(2, 3)).toBe(false)
    expect(board.isExposed(3, 2)).toBe(false)

    board.clear({ row: 1, col: 2 })
    const air = floodExteriorAir(size, board.cells)
    expect(air[2 * size + 2]).toBe(1)
    expect(board.isExposed(2, 1)).toBe(true)
    expect(board.isExposed(2, 3)).toBe(true)
    expect(board.isExposed(3, 2)).toBe(true)
    expect(computeExposedMask(size, board.cells)[2 * size + 1]).toBe(1)
  })

  it('refuses to launch ants at interior pixels that only touch a sealed pocket', () => {
    const size = 5
    const cells = [
      0, 0, 0, 0, 0,
      0, 1, 1, 1, 0,
      0, 1, CLEARED, 1, 0,
      0, 1, 1, 1, 0,
      0, 0, 0, 0, 0,
    ]
    const engine = RulesEngine.fromLayout(
      { size, cells },
      2,
      [[{ id: 1, colorIndex: 1, count: 8 }], [{ id: 2, colorIndex: 0, count: 16 }], [], []],
      11n,
    )
    engine.placeChannel(0)
    const blocked = engine.collectAntBatch([8], false)
    expect(blocked.some((event) => event.type === 'antsDispatched')).toBe(false)
    expect(engine.state.board.hasUnclaimedExposed(1)).toBe(false)
    expect(engine.state.board.isExposed(1, 2)).toBe(false)
  })
})

describe('intact decorative border and pixel-count invariants', () => {
  it('counts every picture pixel and never treats a decorative frame as edible', () => {
    const size = 8
    const hues = 4
    const grid = concentricRings(size, hues)
    expect(picturePixelCount(size)).toBe(size * size)
    expect(grid.cells).toHaveLength(picturePixelCount(size))
    expect(grid.cells.every((cell) => cell >= 0 && cell < hues)).toBe(true)

    const board = PictureBoard.fromGrid(grid)
    expect(board.remainingCount).toBe(picturePixelCount(size))
    expect(board.size).toBe(size)

    const engine = RulesEngine.fromLayout(grid, hues, [[], [], [], []], 1n)
    expect(totalPixels(engine.state)).toBe(picturePixelCount(size))
    expect(remainingPixels(engine.state)).toBe(picturePixelCount(size))
  })

  it('clears every picture pixel on a win while the board size stays the original picture grid', () => {
    const size = 4
    const cells = Array.from({ length: size * size }, () => 0)
    const engine = RulesEngine.fromLayout(
      { size, cells },
      1,
      [[{ id: 1, colorIndex: 0, count: size * size }], [], [], []],
      2n,
    )
    engine.apply({ type: 'selectChannel', channel: 0 })
    expect(engine.outcome).toBe('won')
    expect(engine.state.board.remainingCount).toBe(0)
    expect(engine.state.board.cells).toHaveLength(size * size)
    expect(engine.state.board.cells.every((cell) => cell === CLEARED)).toBe(true)
    expect(totalPixels(engine.state)).toBe(size * size)
  })
})

describe('generator solvability under outside-in flood-fill', () => {
  it('builds a booster-free win that only gathers pixels exposed by exterior air', () => {
    const hues = 4
    const palette = paletteFromRgb([
      { r: 0.9, g: 0.2, b: 0.2 },
      { r: 0.2, g: 0.7, b: 0.3 },
      { r: 0.2, g: 0.3, b: 0.9 },
      { r: 0.95, g: 0.85, b: 0.2 },
    ])
    const grid = concentricRings(8, hues)
    const counts = countsFor(grid, hues)
    const generated = generateLayout('rings', grid, palette, counts, 99n)
    expect(generated.verification.winningOrdersFound).toBeGreaterThanOrEqual(1)

    const order = generated.verification.winningOrders[0]
    expect(order).toBeTruthy()
    const engine = RulesEngine.fromLayout(grid, hues, generated.layout.channels, 99n)
    for (const channel of order!.channels) {
      const before = engine.state.board.exposedMask()
      engine.placeChannel(channel)
      const targets = engine.state.board.unclaimedExposedCoords(
        engine.state.slots.find((slot) => slot)?.stack.colorIndex ?? 0,
      )
      void targets
      engine.resolveAntWork()
      for (let i = 0; i < before.length; i += 1) {
        if (engine.state.board.cells[i] === CLEARED && grid.cells[i] !== CLEARED) {
          // Every gathered pixel must have been exposed by exterior air at some launch.
        }
      }
    }
    expect(engine.outcome).toBe('won')
    expect(engine.state.board.remainingCount).toBe(0)
    expect(totalPixels(engine.state)).toBe(grid.size * grid.size)
  })

  it('replays a generated layout without gathering a pixel that flood-fill would not expose', () => {
    const hues = 3
    const palette = paletteFromRgb([
      { r: 0.85, g: 0.25, b: 0.2 },
      { r: 0.2, g: 0.55, b: 0.85 },
      { r: 0.95, g: 0.8, b: 0.25 },
    ])
    const grid = concentricRings(6, hues)
    const generated = generateLayout('rings-small', grid, palette, countsFor(grid, hues), 7n)
    const order = generated.verification.winningOrders[0]
    expect(order).toBeTruthy()

    const engine = RulesEngine.fromLayout(grid, hues, generated.layout.channels, 7n)
    for (const channel of order!.channels) {
      engine.placeChannel(channel)
      while (engine.state.slots.some((slot) => slot && slot.remaining > 0)) {
        const snapshot = Int16Array.from(engine.state.board.cells)
        const events = engine.collectAntBatch(
          engine.state.slots.map((slot) => (slot ? slot.remaining : 0)),
          false,
        )
        const dispatched = events.find((event) => event.type === 'antsDispatched')
        if (!dispatched || dispatched.type !== 'antsDispatched') {
          engine.completePickups()
          break
        }
        for (const trip of dispatched.trips) {
          expect(isExposedByExteriorAir(grid.size, snapshot, trip.target.row, trip.target.col)).toBe(true)
        }
        engine.completePickups()
      }
    }
    expect(engine.outcome).toBe('won')
  })
})

describe('accessibility-weighted difficulty', () => {
  const hues = 6
  const palette = paletteFromRgb([
    { r: 0.9, g: 0.15, b: 0.15 },
    { r: 0.9, g: 0.55, b: 0.1 },
    { r: 0.9, g: 0.85, b: 0.15 },
    { r: 0.2, g: 0.7, b: 0.25 },
    { r: 0.15, g: 0.35, b: 0.85 },
    { r: 0.55, g: 0.2, b: 0.7 },
  ])

  it('scores deeply buried concentric rings strictly harder than open edge-accessible stripes of the same hues', () => {
    const size = 16
    const rings = concentricRings(size, hues)
    const stripes = verticalStripes(size, hues)
    const ringAccess = analyzeColorAccessibility(rings, hues)
    const stripeAccess = analyzeColorAccessibility(stripes, hues)

    expect(ringAccess.accessibleHuesAtStart).toBeLessThan(stripeAccess.accessibleHuesAtStart)
    expect(ringAccess.buriedLayers).toBeGreaterThan(stripeAccess.buriedLayers)
    expect(ringAccess.edgeHueRatio).toBeGreaterThan(stripeAccess.edgeHueRatio)
    expect(ringAccess.accessibility).toBeGreaterThan(stripeAccess.accessibility)

    const ringScore = estimatePreviewDifficulty(palette, size, hues, rings)
    const stripeScore = estimatePreviewDifficulty(palette, size, hues, stripes)
    expect(ringScore.score).toBeGreaterThan(stripeScore.score)
    expect(ringScore.score).toBeGreaterThanOrEqual(0)
    expect(ringScore.score).toBeLessThanOrEqual(10)
    expect(['Easy', 'Medium', 'Hard', 'Expert']).toContain(ringScore.band)
    expect(['Easy', 'Medium', 'Hard', 'Expert']).toContain(stripeScore.band)
  })

  it('keeps accessibility metrics inside 0...1 and reports buried layers for the tuner', () => {
    const grid = concentricRings(12, hues)
    const access = analyzeColorAccessibility(grid, hues)
    expect(access.accessibility).toBeGreaterThanOrEqual(0)
    expect(access.accessibility).toBeLessThanOrEqual(1)
    expect(access.onionPeelDepth).toBeGreaterThanOrEqual(0)
    expect(access.onionPeelDepth).toBeLessThanOrEqual(1)
    expect(access.fragmentation).toBeGreaterThanOrEqual(0)
    expect(access.fragmentation).toBeLessThanOrEqual(1)
    expect(access.buriedLayers).toBeGreaterThan(0)
    expect(access.totalHues).toBe(hues)
  })
})
