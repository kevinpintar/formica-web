import { describe, expect, it } from 'vitest'
import {
  buildDebugSnapshot,
  decodeCellsRle,
  encodeCellsRle,
  type DebugSnapshot,
} from './debugSnapshot'
import { RulesEngine } from './rules'
import { srgbToOklab } from './oklab'
import { CLEARED, type PaletteColor, type SavedPuzzle } from './types'
import { emptyStats } from './types'

function paletteFromRgb(colors: Array<{ r: number; g: number; b: number }>): PaletteColor[] {
  return colors.map((srgb) => ({ srgb, oklab: srgbToOklab(srgb) }))
}

function puzzleFor(gridSize: number, cells: number[], palette: PaletteColor[]): SavedPuzzle {
  return {
    id: 'snap-puzzle',
    schemaVersion: 1,
    title: 'IMG_3569',
    createdAt: '2026-12-25T00:00:00.000Z',
    modifiedAt: '2026-12-25T00:00:00.000Z',
    sampleId: null,
    photoDataUrl: '',
    crop: { x: 0, y: 0, size: 1 },
    gridSize,
    hueCount: palette.length,
    bias: { perceptualClustering: 0.55, saturation: 0.12, contrast: 0.08, featurePreservation: 0.45 },
    palette,
    grid: { size: gridSize, cells },
    colorCounts: palette.map((_, index) => cells.filter((cell) => cell === index).length),
    stats: emptyStats(),
    userRating: null,
    imported: false,
  }
}

describe('cells RLE', () => {
  it('round-trips mixed cleared and painted cells, including a 128-wide board', () => {
    const small = [0, 0, 0, 1, 1, CLEARED, CLEARED, 2]
    expect(decodeCellsRle(encodeCellsRle(small))).toEqual(small)

    const size = 128
    const cells = Array.from({ length: size * size }, (_, i) => {
      if (i < size * 12) return CLEARED
      const row = Math.floor(i / size)
      const col = i % size
      return (Math.floor(row / 16) + Math.floor(col / 16)) % 2
    })
    const rle = encodeCellsRle(cells)
    expect(rle.length).toBeLessThan(cells.length)
    expect(decodeCellsRle(rle)).toEqual(cells)
  })
})

describe('debug snapshot diagnostics', () => {
  it('reports exposed vs claimed counts and why a staged slot can or cannot launch', () => {
    const size = 4
    const cells = [
      0, 0, 1, 1,
      0, 2, 2, 1,
      0, 2, 2, 1,
      0, 0, 1, 1,
    ]
    const palette = paletteFromRgb([
      { r: 0.02, g: 0.02, b: 0.02 },
      { r: 0.12, g: 0.11, b: 0.1 },
      { r: 0.9, g: 0.2, b: 0.2 },
    ])
    const engine = RulesEngine.fromLayout(
      { size, cells },
      3,
      [[{ id: 11, colorIndex: 0, count: 6 }], [{ id: 12, colorIndex: 2, count: 4 }], [{ id: 13, colorIndex: 1, count: 6 }], []],
      3n,
    )
    engine.placeChannel(0)
    engine.placeChannel(1)
    engine.collectAntBatch([2, 0], false)

    const snapshot: DebugSnapshot = buildDebugSnapshot({
      puzzle: puzzleFor(size, cells, palette),
      engine,
      seed: 'abc',
      elapsedSeconds: 12.5,
      capturedAt: '2026-12-25T18:00:00.000Z',
    })

    expect(snapshot.schema).toBe('formica-debug-snapshot-v1')
    expect(snapshot.capturedAt).toBe('2026-12-25T18:00:00.000Z')
    expect(snapshot.puzzle.remainingPixels).toBe(size * size)
    expect(decodeCellsRle(snapshot.grid.cellsRle)).toEqual(engine.state.board.cells.length ? Array.from(engine.state.board.cells) : [])

    const slot0 = snapshot.staged.find((slot) => slot.slotIndex === 0)
    const slot1 = snapshot.staged.find((slot) => slot.slotIndex === 1)
    expect(slot0?.colorIndex).toBe(0)
    expect(slot0?.inFlight).toBe(2)
    expect(slot0?.remaining).toBe(4)
    expect(slot0?.exposedTotal).toBe(engine.state.board.exposedCount(0))
    expect(slot0?.exposedUnclaimed).toBe(engine.state.board.unclaimedExposedCount(0))
    expect(slot0?.canLaunchNow).toBe(engine.state.board.hasUnclaimedExposed(0))
    expect(slot0?.sampleExposedCoords.length).toBeLessThanOrEqual(8)

    expect(slot1?.colorIndex).toBe(2)
    expect(slot1?.exposedTotal).toBe(0)
    expect(slot1?.exposedUnclaimed).toBe(0)
    expect(slot1?.canLaunchNow).toBe(false)
    expect(slot1?.blockReason).toMatch(/buried|no exposed/i)

    const color0 = snapshot.exposedByColor.find((entry) => entry.colorIndex === 0)
    expect(color0?.exposedCount).toBe(engine.state.board.exposedCount(0))
    expect(color0?.unclaimedExposedCount).toBe(engine.state.board.unclaimedExposedCount(0))
    expect(color0?.remainingCount).toBe(engine.state.board.remainingCountOf(0))
    expect(snapshot.claimedCells).toHaveLength(2)
    expect(snapshot.activeTrips).toHaveLength(2)
    expect(snapshot.palette[0]?.hex).toMatch(/^#[0-9a-f]{6}$/)
  })
})
