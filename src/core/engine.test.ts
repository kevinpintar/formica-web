import { describe, expect, it } from 'vitest'
import { PictureBoard } from './board'
import { createClock, elapsedSeconds, freezeClock, pauseClock, resetClock, resumeClock, startClock } from './clock'
import { generateLayout } from './generator'
import { srgbToOklab } from './oklab'
import { computeDispatchIntervalMs, computeMaxInFlight } from './pacing'
import { maxStackSize, partitionStacks, stackSizeRange } from './partition'
import { quantize } from './quantizer'
import { accountingHolds, channelAccountingHolds, RulesEngine } from './rules'
import { sampleImage } from './samples'
import {
  clampRating,
  decodeStats,
  formatCompact,
  formatMmss,
  hudScoreLabel,
  libraryScoreLabel,
  recordFailure,
  recordPlay,
  recordWin,
  scoreToBeat,
} from './scoring'
import { DEFAULT_BIAS, emptyStats } from './types'

function solidImage(size: number, color: { r: number; g: number; b: number }) {
  return {
    width: size,
    height: size,
    pixels: Array.from({ length: size * size }, () => ({ ...color })),
  }
}

function checkerImage(size: number) {
  const pixels = []
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const on = (x + y) % 2 === 0
      pixels.push(on ? { r: 0.9, g: 0.2, b: 0.2 } : { r: 0.2, g: 0.3, b: 0.85 })
    }
  }
  return { width: size, height: size, pixels }
}

describe('Oklab quantization', () => {
  it('converts sRGB primaries into distinct Oklab coordinates', () => {
    const red = srgbToOklab({ r: 1, g: 0, b: 0 })
    const green = srgbToOklab({ r: 0, g: 1, b: 0 })
    const blue = srgbToOklab({ r: 0, g: 0, b: 1 })
    expect(red.a).toBeGreaterThan(0)
    expect(green.a).toBeLessThan(0)
    expect(blue.b).toBeLessThan(0)
  })

  it('merges near-duplicate dark hues so visually identical blacks share one palette index', () => {
    const size = 32
    const pixels = []
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const n = ((x * 13 + y * 7) % 5) / 255
        if (x > 10 && x < 22 && y > 10 && y < 22) {
          pixels.push({ r: 0.72, g: 0.2, b: 0.18 })
        } else {
          pixels.push({ r: 0.012 + n, g: 0.01 + n * 0.5, b: 0.008 })
        }
      }
    }
    const result = quantize({ width: size, height: size, pixels }, 32, 12, DEFAULT_BIAS, 4n)
    const dark = result.palette
      .map((color, index) => ({ color, index }))
      .filter((entry) => entry.color.oklab.L < 0.2)
    expect(dark.length).toBeGreaterThan(0)
    for (let i = 0; i < dark.length; i += 1) {
      for (let j = i + 1; j < dark.length; j += 1) {
        const dL = dark[i].color.oklab.L - dark[j].color.oklab.L
        const da = dark[i].color.oklab.a - dark[j].color.oklab.a
        const db = dark[i].color.oklab.b - dark[j].color.oklab.b
        expect(Math.sqrt(dL * dL + da * da + db * db)).toBeGreaterThanOrEqual(0.02)
      }
    }
    expect(result.colorCounts.reduce((sum, n) => sum + n, 0)).toBe(size * size)
    expect(accountingHolds(result.grid, result.colorCounts)).toBe(true)
  })

  it('quantizes a fixture to a stable palette with exact full-grid counts and no dithering', () => {
    const image = checkerImage(32)
    const first = quantize(image, 32, 8, DEFAULT_BIAS, 42n)
    const second = quantize(image, 32, 8, DEFAULT_BIAS, 42n)
    expect(first.grid.size).toBe(32)
    expect(first.grid.cells).toHaveLength(32 * 32)
    expect(first.colorCounts.reduce((sum, n) => sum + n, 0)).toBe(32 * 32)
    expect(accountingHolds(first.grid, first.colorCounts)).toBe(true)
    expect(first.palette.length).toBeGreaterThanOrEqual(2)
    expect(first.palette.length).toBeLessThanOrEqual(8)
    expect(first.grid.cells).toEqual(second.grid.cells)
    expect(first.palette).toEqual(second.palette)
    const unique = new Set(first.grid.cells)
    expect(unique.size).toBe(first.palette.length)
  })

  it('keeps hue count inside 8...32 and supports every board size', () => {
    const image = sampleImage('citrus', 64)
    for (const size of [32, 48, 64, 96, 128]) {
      const result = quantize(image, size, 12, DEFAULT_BIAS, 7n)
      expect(result.grid.size).toBe(size)
      expect(result.effectiveHueCount).toBeGreaterThanOrEqual(1)
      expect(result.effectiveHueCount).toBeLessThanOrEqual(12)
      expect(result.colorCounts.reduce((sum, n) => sum + n, 0)).toBe(size * size)
    }
    const clamped = quantize(solidImage(16, { r: 0.4, g: 0.5, b: 0.2 }), 64, 99, DEFAULT_BIAS, 1n)
    expect(clamped.effectiveHueCount).toBeLessThanOrEqual(32)
  })
})

describe('exposed-pixel reachability', () => {
  it('exposes only border pixels on a fresh board and opens interior cells after a neighbor is cleared', () => {
    const size = 4
    const cells = Array.from({ length: size * size }, (_, i) => i % 3)
    const board = new PictureBoard(size, cells)
    expect(board.isExposed(0, 0)).toBe(true)
    expect(board.isExposed(1, 1)).toBe(false)
    expect(board.isExposed(2, 2)).toBe(false)
    board.clear({ row: 0, col: 1 })
    expect(board.isExposed(1, 1)).toBe(true)
    expect(board.isCleared(0, 1)).toBe(true)
    expect(board.remainingCount).toBe(size * size - 1)
  })

  it('lets a matching stack gather exposed pixels and wait when its color is buried', () => {
    const size = 4
    const cells = [
      0, 0, 0, 0,
      0, 1, 1, 0,
      0, 1, 1, 0,
      0, 0, 0, 0,
    ]
    const grid = { size, cells }
    const engine = RulesEngine.fromLayout(
      grid,
      2,
      [[{ id: 1, colorIndex: 1, count: 4 }], [{ id: 9, colorIndex: 0, count: 12 }], [], []],
      1n,
    )
    expect(engine.state.board.hasExposed(1)).toBe(false)
    engine.apply({ type: 'selectChannel', channel: 0 })
    expect(engine.state.slots[0]?.remaining).toBe(4)
    expect(engine.outcome).toBe('playing')

    const opener = RulesEngine.fromLayout(
      grid,
      2,
      [[{ id: 2, colorIndex: 0, count: 12 }], [{ id: 3, colorIndex: 1, count: 4 }], [], []],
      2n,
    )
    opener.apply({ type: 'selectChannel', channel: 0 })
    expect(opener.state.board.remainingCountOf(0)).toBe(0)
    opener.apply({ type: 'selectChannel', channel: 1 })
    expect(opener.outcome).toBe('won')
  })

  it('does not launch an ant toward an interior pixel until the blocking neighbor is actually cleared', () => {
    const size = 4
    const cells = [
      0, 0, 0, 0,
      0, 1, 1, 0,
      0, 1, 1, 0,
      0, 0, 0, 0,
    ]
    const engine = RulesEngine.fromLayout(
      { size, cells },
      2,
      [[{ id: 1, colorIndex: 1, count: 4 }], [{ id: 2, colorIndex: 0, count: 12 }], [], []],
      3n,
    )
    engine.placeChannel(0)
    const blockedLaunch = engine.collectAntBatch([4], false)
    expect(blockedLaunch.some((event) => event.type === 'antsDispatched')).toBe(false)
    expect(engine.state.board.hasUnclaimedExposed(1)).toBe(false)
    expect(engine.state.board.isExposed(1, 1)).toBe(false)

    engine.placeChannel(1)
    const borderLaunch = engine.collectAntBatch([0, 12], false)
    const dispatched = borderLaunch.find((event) => event.type === 'antsDispatched')
    expect(dispatched && dispatched.type === 'antsDispatched' ? dispatched.trips.length : 0).toBeGreaterThan(0)
    expect(engine.state.board.isCleared(0, 1)).toBe(false)
    expect(engine.state.board.isExposed(1, 1)).toBe(false)
    const stillBlocked = engine.collectAntBatch([4, 0], false)
    expect(stillBlocked.some((event) => event.type === 'antsDispatched')).toBe(false)

    engine.completePickups()
    expect(engine.state.board.isExposed(1, 1)).toBe(true)
    expect(engine.state.board.hasUnclaimedExposed(1)).toBe(true)

    const interiorLaunch = engine.collectAntBatch([4, 0], false)
    const interior = interiorLaunch.find((event) => event.type === 'antsDispatched')
    expect(interior && interior.type === 'antsDispatched' ? interior.trips.length : 0).toBeGreaterThan(0)
    expect(interior && interior.type === 'antsDispatched' ? interior.trips.every((item) => item.colorIndex === 1) : false).toBe(
      true,
    )
    expect(
      interior && interior.type === 'antsDispatched'
        ? interior.trips.every((item) => engine.state.board.isClaimed(item.target.row, item.target.col))
        : false,
    ).toBe(true)
  })

  it('never lets two ants claim the same exposed pixel', () => {
    const size = 3
    const cells = [
      1, 0, 0,
      0, 0, 0,
      0, 0, 0,
    ]
    const engine = RulesEngine.fromLayout(
      { size, cells },
      2,
      [[{ id: 1, colorIndex: 1, count: 1 }], [{ id: 2, colorIndex: 1, count: 1 }], [], []],
      4n,
    )
    engine.placeChannel(0)
    engine.placeChannel(1)
    expect(engine.state.board.unclaimedExposedCoords(1)).toHaveLength(1)

    const first = engine.collectAntBatch([1, 1], false)
    const firstTrips = first.find((event) => event.type === 'antsDispatched')
    expect(firstTrips && firstTrips.type === 'antsDispatched' ? firstTrips.trips.length : 0).toBe(1)
    const claimed = firstTrips && firstTrips.type === 'antsDispatched' ? firstTrips.trips[0].target : null
    expect(claimed).toEqual({ row: 0, col: 0 })
    expect(engine.state.board.isClaimed(0, 0)).toBe(true)
    expect(engine.state.board.unclaimedExposedCoords(1)).toHaveLength(0)

    const second = engine.collectAntBatch([1, 1], false)
    expect(second.some((event) => event.type === 'antsDispatched')).toBe(false)
    expect(engine.state.inFlight).toHaveLength(1)
    expect(engine.state.slots.filter((slot) => slot && slot.remaining > 0)).toHaveLength(1)
  })

  it('declares deadlock only when slots are full, no ants are flying, and no unclaimed exposed match remains', () => {
    const size = 3
    const cells = [
      0, 0, 0,
      0, 1, 0,
      0, 0, 0,
    ]
    const engine = RulesEngine.fromLayout(
      { size, cells },
      2,
      [
        [
          { id: 1, colorIndex: 1, count: 1 },
          { id: 5, colorIndex: 1, count: 1 },
        ],
        [{ id: 2, colorIndex: 1, count: 1 }],
        [{ id: 3, colorIndex: 1, count: 1 }],
        [{ id: 4, colorIndex: 1, count: 1 }],
      ],
      5n,
    )
    engine.placeChannel(0)
    engine.placeChannel(1)
    engine.placeChannel(2)
    engine.placeChannel(3)
    engine.placeChannel(0)
    expect(engine.state.slots.every((slot) => slot !== null)).toBe(true)
    expect(engine.state.board.hasUnclaimedExposed(1)).toBe(false)
    expect(engine.isLost).toBe(true)
  })
})

describe('constructive solvable generation', () => {
  it('partitions stacks with exact per-color accounting', () => {
    const counts = [40, 24, 16, 8, 8, 8, 8, 16]
    const stacks = partitionStacks(counts, 32, 99n)
    const sums = counts.map(() => 0)
    for (const stack of stacks) sums[stack.colorIndex] += stack.count
    expect(sums).toEqual(counts)
  })

  it('caps stack sizes by grid and splits leftover remainders instead of a giant tail stack', () => {
    const cases: Array<{ size: 32 | 48 | 64 | 96 | 128; counts: number[] }> = [
      { size: 32, counts: [420, 204, 180, 120, 100] },
      { size: 48, counts: [900, 400, 304, 250, 200, 150, 100] },
      { size: 64, counts: [1800, 700, 500, 400, 296, 200, 200] },
      { size: 96, counts: [3200, 1800, 1400, 900, 700, 616, 400, 200] },
      { size: 128, counts: [5200, 3100, 2400, 1800, 1400, 1100, 784, 600] },
    ]
    for (const fixture of cases) {
      const total = fixture.counts.reduce((sum, n) => sum + n, 0)
      expect(total).toBe(fixture.size * fixture.size)
      const stacks = partitionStacks(fixture.counts, fixture.size, 204n)
      const cap = maxStackSize(fixture.size)
      const range = stackSizeRange(fixture.size)
      expect(stacks.every((stack) => stack.count <= cap)).toBe(true)
      expect(stacks.some((stack) => stack.count >= 204)).toBe(false)
      const typical = stacks.filter((stack) => stack.count >= range.targetMin)
      if (typical.length > 0) {
        const mean = typical.reduce((sum, stack) => sum + stack.count, 0) / typical.length
        expect(mean).toBeGreaterThanOrEqual(range.targetMin - 4)
        expect(mean).toBeLessThanOrEqual(range.hardCap)
      }
      const sums = fixture.counts.map(() => 0)
      for (const stack of stacks) sums[stack.colorIndex] += stack.count
      expect(sums).toEqual(fixture.counts)
    }

    const leftover = partitionStacks([204], 64, 7n)
    expect(leftover.every((stack) => stack.count <= 48)).toBe(true)
    expect(leftover.reduce((sum, stack) => sum + stack.count, 0)).toBe(204)
    expect(Math.max(...leftover.map((stack) => stack.count))).toBeLessThan(80)
  })

  it('generates a citrus layout with exact accounting and at least one booster-free win', () => {
    const image = sampleImage('citrus', 96)
    const quantized = quantize(image, 32, 10, DEFAULT_BIAS, 11n)
    const generated = generateLayout('citrus', quantized.grid, quantized.palette, quantized.colorCounts, 12345n)
    expect(channelAccountingHolds(generated.layout.channels, quantized.colorCounts)).toBe(true)
    expect(generated.layout.channels).toHaveLength(4)
    expect(generated.verification.winningOrdersFound).toBeGreaterThanOrEqual(1)
    const cap = maxStackSize(32)
    for (const channel of generated.layout.channels) {
      for (const stack of channel) {
        expect(stack.count).toBeLessThanOrEqual(cap)
      }
    }
    const order = generated.verification.winningOrders[0]
    if (order) {
      const engine = RulesEngine.fromLayout(
        quantized.grid,
        quantized.palette.length,
        generated.layout.channels,
        12345n,
      )
      for (const channel of order.channels) {
        engine.apply({ type: 'selectChannel', channel })
      }
      expect(engine.outcome).toBe('won')
    } else {
      expect(generated.layout.winningOrdersFound).toBeGreaterThanOrEqual(1)
    }
  })
})

describe('adaptive ant dispatch pacing', () => {
  it('uses a gentler interval for short stacks and ramps larger stacks smoothly', () => {
    const short = computeDispatchIntervalMs(10, 1)
    const medium = computeDispatchIntervalMs(22, 1)
    const large = computeDispatchIntervalMs(40, 1)
    expect(short).toBeGreaterThanOrEqual(260)
    expect(short).toBeLessThanOrEqual(340)
    expect(medium).toBeGreaterThanOrEqual(170)
    expect(medium).toBeLessThanOrEqual(240)
    expect(large).toBeGreaterThanOrEqual(95)
    expect(large).toBeLessThanOrEqual(150)
    expect(short).toBeGreaterThan(medium)
    expect(medium).toBeGreaterThan(large)
    expect(computeDispatchIntervalMs(15, 1)).toBeGreaterThan(computeDispatchIntervalMs(16, 1))
    expect(computeDispatchIntervalMs(30, 1)).toBeGreaterThan(computeDispatchIntervalMs(31, 1))
  })

  it('raises the in-flight cap as remaining stack size grows', () => {
    expect(computeMaxInFlight(10)).toBeLessThan(computeMaxInFlight(22))
    expect(computeMaxInFlight(22)).toBeLessThan(computeMaxInFlight(40))
    expect(computeMaxInFlight(8)).toBeGreaterThanOrEqual(2)
    expect(computeMaxInFlight(40)).toBeGreaterThanOrEqual(8)
  })
})

describe('two-tier scoring, ratings, and timer formatting', () => {
  it('formats live MM:SS clocks and compact score labels', () => {
    expect(formatMmss(0)).toBe('00:00')
    expect(formatMmss(5)).toBe('00:05')
    expect(formatMmss(78)).toBe('01:18')
    expect(formatMmss(61.9)).toBe('01:01')
    expect(formatMmss(600)).toBe('10:00')
    expect(formatMmss(-3)).toBe('00:00')
    expect(formatCompact(78)).toBe('1:18')
    expect(hudScoreLabel({ kind: 'unplayed' })).toBe('No score yet')
    expect(libraryScoreLabel({ kind: 'unplayed' })).toBe('Unplayed')
    expect(hudScoreLabel({ kind: 'pixelsEaten', pixels: 1840, total: 2304 })).toBe('Best 1,840 px')
    expect(hudScoreLabel({ kind: 'completionTime', seconds: 78 })).toBe('Beat 1:18')
  })

  it('uses best pixels eaten until the first clear, then fastest completion time forever', () => {
    let stats = emptyStats()
    expect(scoreToBeat(stats, 2304)).toEqual({ kind: 'unplayed' })

    stats = recordPlay(stats, '1')
    let failure = recordFailure(stats, 840, 2304, 22)
    stats = failure.stats
    expect(stats.bestPixelsEaten).toBe(840)
    expect(failure.outcome.isNewRecord).toBe(true)
    expect(scoreToBeat(stats, 2304)).toEqual({ kind: 'pixelsEaten', pixels: 840, total: 2304 })

    stats = recordPlay(stats, '2')
    const clear = recordWin(stats, 78, 24, 2304, 2304)
    stats = clear.stats
    expect(clear.outcome.isFirstClear).toBe(true)
    expect(clear.outcome.isNewRecord).toBe(true)
    expect(stats.bestTimeSeconds).toBe(78)
    expect(scoreToBeat(stats, 2304)).toEqual({ kind: 'completionTime', seconds: 78 })

    stats = recordPlay(stats, '3')
    const faster = recordWin(stats, 61.4, 22, 2304, 2304)
    stats = faster.stats
    expect(faster.outcome.isNewRecord).toBe(true)
    expect(stats.bestTimeSeconds).toBe(61.4)

    stats = recordPlay(stats, '4')
    const slower = recordWin(stats, 90, 30, 2304, 2304)
    expect(slower.outcome.isNewRecord).toBe(false)
    expect(slower.stats.bestTimeSeconds).toBe(61.4)

    stats = recordPlay(faster.stats, '5')
    failure = recordFailure(stats, 2000, 2304, 55)
    expect(failure.outcome.isNewRecord).toBe(false)
    expect(scoreToBeat(failure.stats, 2304)).toEqual({ kind: 'completionTime', seconds: 61.4 })
  })

  it('decodes legacy stats and clamps personal ratings to 1...5', () => {
    const legacy = decodeStats({ plays: 3, wins: 2, bestTime: 19, bestMoves: 14 })
    expect(legacy.bestPixelsEaten).toBe(0)
    expect(legacy.bestTimeSeconds).toBe(19)
    expect(scoreToBeat(legacy, 1024)).toEqual({ kind: 'completionTime', seconds: 19 })
    expect(clampRating(0)).toBe(1)
    expect(clampRating(9)).toBe(5)
    expect(clampRating(3)).toBe(3)
    expect(clampRating(null)).toBe(null)
  })

  it('starts, pauses, resumes, freezes, and resets the gameplay clock', () => {
    let clock = createClock()
    const t0 = 1_000_000
    expect(elapsedSeconds(clock, t0)).toBe(0)
    clock = startClock(clock, t0)
    expect(elapsedSeconds(clock, t0 + 4000)).toBeCloseTo(4)
    clock = pauseClock(clock, t0 + 4000)
    expect(elapsedSeconds(clock, t0 + 20_000)).toBeCloseTo(4)
    clock = resumeClock(clock, t0 + 20_000)
    expect(elapsedSeconds(clock, t0 + 23_000)).toBeCloseTo(7)
    clock = freezeClock(clock, t0 + 23_000)
    expect(elapsedSeconds(clock, t0 + 40_000)).toBeCloseTo(7)
    clock = resumeClock(clock, t0 + 40_000)
    expect(elapsedSeconds(clock, t0 + 50_000)).toBeCloseTo(7)
    clock = resetClock()
    expect(clock.hasStarted).toBe(false)
    expect(elapsedSeconds(clock, t0 + 80_000)).toBe(0)
  })
})
