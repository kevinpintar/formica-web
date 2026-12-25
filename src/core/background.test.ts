import { describe, expect, it } from 'vitest'
import { applyBackgroundPattern, detectSolidBackground, type BackgroundPattern } from './background'
import { srgbToOklab } from './oklab'
import { colorCountsFor, quantize } from './quantizer'
import { computeExposedMask } from './reachability'
import { sampleImage } from './samples'
import { DEFAULT_BIAS, type PaletteColor, type QuantizedGrid } from './types'

function paletteFromRgb(colors: Array<{ r: number; g: number; b: number }>): PaletteColor[] {
  return colors.map((srgb) => ({ srgb, oklab: srgbToOklab(srgb) }))
}

const BLACK = { r: 0.02, g: 0.02, b: 0.02 }
const CREAM = { r: 0.96, g: 0.9, b: 0.72 }
const CORAL = { r: 0.92, g: 0.38, b: 0.32 }
const TEAL = { r: 0.18, g: 0.62, b: 0.64 }
const GOLD = { r: 0.94, g: 0.74, b: 0.18 }

function encasedSubjectGrid(size = 32): { grid: QuantizedGrid; palette: PaletteColor[] } {
  const palette = paletteFromRgb([BLACK, CREAM, CORAL, TEAL, GOLD])
  const cells = new Array<number>(size * size).fill(0)
  const cx = (size - 1) / 2
  const cy = (size - 1) / 2
  const radius = size * 0.28
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const dx = col - cx
      const dy = row - cy
      const dist = Math.hypot(dx, dy)
      const i = row * size + col
      if (dist <= radius) {
        cells[i] = dist < radius * 0.35 ? 2 : dist < radius * 0.7 ? 3 : 1
      }
    }
  }
  // Interior black pupils — same color as the background, fully enclosed by the subject.
  const pupil = Math.max(1, Math.round(size * 0.04))
  for (const [pr, pc] of [
    [Math.round(cy - size * 0.06), Math.round(cx - size * 0.07)],
    [Math.round(cy - size * 0.06), Math.round(cx + size * 0.07)],
  ] as const) {
    for (let row = pr - pupil; row <= pr + pupil; row += 1) {
      for (let col = pc - pupil; col <= pc + pupil; col += 1) {
        if (row < 0 || col < 0 || row >= size || col >= size) continue
        if (Math.hypot(col - pc, row - pr) <= pupil) cells[row * size + col] = 0
      }
    }
  }
  return { grid: { size, cells }, palette }
}

function multiColorScene(size = 32): { grid: QuantizedGrid; palette: PaletteColor[] } {
  const palette = paletteFromRgb([
    { r: 0.33, g: 0.62, b: 0.95 },
    { r: 0.28, g: 0.55, b: 0.22 },
    { r: 0.98, g: 0.78, b: 0.12 },
    { r: 0.86, g: 0.18, b: 0.22 },
    { r: 0.18, g: 0.46, b: 0.62 },
  ])
  const cells = new Array<number>(size * size)
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const band = Math.floor((row / size) * palette.length)
      cells[row * size + col] = Math.min(palette.length - 1, band)
    }
  }
  return { grid: { size, cells }, palette }
}

function edgeExposedColors(grid: QuantizedGrid): Set<number> {
  const exposed = computeExposedMask(grid.size, grid.cells)
  const colors = new Set<number>()
  for (let i = 0; i < grid.cells.length; i += 1) {
    if (exposed[i] === 1) colors.add(grid.cells[i])
  }
  return colors
}

describe('detectSolidBackground', () => {
  it('detects a subject encased in solid black', () => {
    const { grid, palette } = encasedSubjectGrid()
    const info = detectSolidBackground(grid, palette)
    expect(info.detected).toBe(true)
    expect(info.colorIndex).toBe(0)
    expect(info.perimeterShare).toBeGreaterThanOrEqual(0.7)
    expect(info.totalShare).toBeGreaterThanOrEqual(0.3)
    expect(info.mask).toHaveLength(grid.cells.length)
    expect(info.mask.some((value) => value === 1)).toBe(true)
  })

  it('detects the Night Emblem sample after quantization', () => {
    const quantized = quantize(sampleImage('night-emblem', 64), 64, 14, DEFAULT_BIAS, 21n)
    const info = detectSolidBackground(quantized.grid, quantized.palette)
    expect(info.detected).toBe(true)
    expect(info.perimeterShare).toBeGreaterThanOrEqual(0.7)
    expect(info.totalShare).toBeGreaterThanOrEqual(0.3)
  })

  it('returns detected: false on a multi-color scene', () => {
    const { grid, palette } = multiColorScene()
    const info = detectSolidBackground(grid, palette)
    expect(info.detected).toBe(false)
  })

  it('never includes interior pixels that share the background color in the mask', () => {
    const { grid, palette } = encasedSubjectGrid()
    const info = detectSolidBackground(grid, palette)
    expect(info.detected).toBe(true)

    let interiorBlack = 0
    for (let i = 0; i < grid.cells.length; i += 1) {
      if (grid.cells[i] !== info.colorIndex) continue
      const row = Math.floor(i / grid.size)
      const col = i % grid.size
      const onPerimeter = row === 0 || col === 0 || row === grid.size - 1 || col === grid.size - 1
      if (!onPerimeter && info.mask[i] === 0) {
        interiorBlack += 1
        expect(info.mask[i]).toBe(0)
      }
    }
    expect(interiorBlack).toBeGreaterThan(0)

    for (let i = 0; i < grid.cells.length; i += 1) {
      if (info.mask[i] === 1) {
        expect(grid.cells[i]).toBe(info.colorIndex)
      }
    }
  })
})

describe('applyBackgroundPattern', () => {
  const patterns: BackgroundPattern[] = ['stripes', 'checker', 'bands', 'mosaic']

  it('leaves the grid unchanged when pattern is none or background is not detected', () => {
    const encased = encasedSubjectGrid()
    const detected = detectSolidBackground(encased.grid, encased.palette)
    const none = applyBackgroundPattern(encased.grid, encased.palette, detected, 'none')
    expect(none.cells).toEqual(encased.grid.cells)

    const scene = multiColorScene()
    const missed = detectSolidBackground(scene.grid, scene.palette)
    const patterned = applyBackgroundPattern(scene.grid, scene.palette, missed, 'checker')
    expect(patterned.cells).toEqual(scene.grid.cells)
  })

  it.each(patterns)(
    'fills only mask pixels with existing palette indices and exposes more edge colors (%s)',
    (pattern) => {
      const { grid, palette } = encasedSubjectGrid()
      const info = detectSolidBackground(grid, palette)
      expect(info.detected).toBe(true)
      expect(edgeExposedColors(grid).size).toBe(1)

      const next = applyBackgroundPattern(grid, palette, info, pattern)
      expect(next.size).toBe(grid.size)
      expect(next.cells).toHaveLength(grid.cells.length)

      for (let i = 0; i < grid.cells.length; i += 1) {
        if (info.mask[i] !== 1) {
          expect(next.cells[i]).toBe(grid.cells[i])
        } else {
          expect(next.cells[i]).toBeGreaterThanOrEqual(0)
          expect(next.cells[i]).toBeLessThan(palette.length)
        }
      }

      const used = new Set(next.cells)
      for (const index of used) {
        expect(index).toBeGreaterThanOrEqual(0)
        expect(index).toBeLessThan(palette.length)
      }

      expect(edgeExposedColors(next).size).toBeGreaterThanOrEqual(2)

      const counts = colorCountsFor(next, palette.length)
      expect(counts.reduce((sum, n) => sum + n, 0)).toBe(grid.size * grid.size)
    },
  )

  it('does not paint checker tiles with two near-duplicate dark palette hues', () => {
    const palette = paletteFromRgb([
      CREAM,
      { r: 0.01, g: 0.01, b: 0.01 },
      { r: 0.018, g: 0.016, b: 0.014 },
      CORAL,
      TEAL,
    ])
    const size = 32
    const cells = new Array<number>(size * size).fill(0)
    for (let row = 10; row < 22; row += 1) {
      for (let col = 10; col < 22; col += 1) {
        cells[row * size + col] = row < 16 ? 3 : 4
      }
    }
    const grid = { size, cells }
    const info = detectSolidBackground(grid, palette)
    expect(info.detected).toBe(true)
    const next = applyBackgroundPattern(grid, palette, info, 'checker')
    const used = new Set<number>()
    for (let i = 0; i < next.cells.length; i += 1) {
      if (info.mask[i] === 1) used.add(next.cells[i])
    }
    expect(used.has(1) && used.has(2)).toBe(false)
    expect(used.size).toBeGreaterThanOrEqual(2)
  })
})
