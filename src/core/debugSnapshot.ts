import type { RulesEngine } from './rules'
import {
  CLEARED,
  rgb8,
  type GameOutcome,
  type PaletteColor,
  type SavedPuzzle,
} from './types'

export const DEBUG_SNAPSHOT_SCHEMA = 'formica-debug-snapshot-v1' as const

export interface DebugSnapshotPaletteEntry {
  index: number
  hex: string
  rgb: { r: number; g: number; b: number }
  oklab: { L: number; a: number; b: number }
}

export interface DebugSnapshotSlot {
  slotIndex: number
  stackId: number
  colorIndex: number
  colorHex: string
  remaining: number
  inFlight: number
  exposedTotal: number
  exposedUnclaimed: number
  sampleExposedCoords: Array<{ row: number; col: number }>
  canLaunchNow: boolean
  blockReason: string
}

export interface DebugSnapshotChannelStack {
  id: number
  colorIndex: number
  colorHex: string
  count: number
}

export interface DebugSnapshotChannel {
  remainingStacks: number
  topStacks: DebugSnapshotChannelStack[]
}

export interface DebugSnapshotTrip {
  id: number
  slot: number
  stackID: number
  colorIndex: number
  target: { row: number; col: number }
  phase: string
  progress: number | null
}

export interface DebugSnapshotColorExposure {
  colorIndex: number
  hex: string
  remainingCount: number
  exposedCount: number
  unclaimedExposedCount: number
}

export interface DebugSnapshot {
  schema: typeof DEBUG_SNAPSHOT_SCHEMA
  capturedAt: string
  puzzle: {
    id: string
    title: string
    seed: string | null
    gridSize: number
    hueCount: number
    elapsedSeconds: number
    remainingPixels: number
    totalPixels: number
    outcome: GameOutcome
  }
  palette: DebugSnapshotPaletteEntry[]
  staged: DebugSnapshotSlot[]
  channels: DebugSnapshotChannel[]
  activeTrips: DebugSnapshotTrip[]
  claimedCells: Array<{ row: number; col: number }>
  exposedByColor: DebugSnapshotColorExposure[]
  grid: {
    size: number
    cellsRle: number[]
  }
}

export interface DebugSnapshotInput {
  puzzle: SavedPuzzle
  engine: RulesEngine
  seed: string | null
  elapsedSeconds: number
  capturedAt?: string
}

export function paletteHex(color: PaletteColor): string {
  const { r, g, b } = rgb8(color.srgb)
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

export function encodeCellsRle(cells: ArrayLike<number>): number[] {
  const rle: number[] = []
  if (cells.length === 0) return rle
  let current = cells[0] ?? CLEARED
  let run = 1
  for (let i = 1; i < cells.length; i += 1) {
    const value = cells[i] ?? CLEARED
    if (value === current) {
      run += 1
      continue
    }
    rle.push(current, run)
    current = value
    run = 1
  }
  rle.push(current, run)
  return rle
}

export function decodeCellsRle(rle: ArrayLike<number>): number[] {
  const cells: number[] = []
  for (let i = 0; i + 1 < rle.length; i += 2) {
    const value = rle[i] ?? CLEARED
    const run = Math.max(0, Math.floor(rle[i + 1] ?? 0))
    for (let n = 0; n < run; n += 1) cells.push(value)
  }
  return cells
}

export function slotBlockReason(input: {
  remaining: number
  inFlight: number
  exposedTotal: number
  exposedUnclaimed: number
  remainingCount: number
}): { canLaunchNow: boolean; blockReason: string } {
  const canLaunchNow = input.remaining > 0 && input.exposedUnclaimed > 0
  if (canLaunchNow) return { canLaunchNow, blockReason: 'ready to launch' }
  if (input.remaining <= 0 && input.inFlight > 0) {
    return { canLaunchNow, blockReason: 'waiting for in-flight ants to finish' }
  }
  if (input.remaining <= 0) return { canLaunchNow, blockReason: 'stack has no remaining ants' }
  if (input.exposedTotal > 0 && input.exposedUnclaimed === 0) {
    return { canLaunchNow, blockReason: 'exposed pixels of this color are already claimed' }
  }
  if (input.remainingCount > 0) {
    return { canLaunchNow, blockReason: 'no exposed pixels of this color — matching pixels are buried' }
  }
  return { canLaunchNow, blockReason: 'no remaining pixels of this color' }
}

export function buildDebugSnapshot(input: DebugSnapshotInput): DebugSnapshot {
  const { puzzle, engine, seed, elapsedSeconds } = input
  const { board } = engine.state
  const palette = puzzle.palette
  const hexFor = (index: number) => (palette[index] ? paletteHex(palette[index]) : '#000000')

  const claimedCells: Array<{ row: number; col: number }> = []
  for (let row = 0; row < board.size; row += 1) {
    for (let col = 0; col < board.size; col += 1) {
      if (board.isClaimed(row, col)) claimedCells.push({ row, col })
    }
  }

  const staged: DebugSnapshotSlot[] = []
  engine.state.slots.forEach((slot, slotIndex) => {
    if (!slot) return
    const colorIndex = slot.stack.colorIndex
    const inFlight = engine.state.inFlight.filter((trip) => trip.slot === slotIndex).length
    const exposedTotal = board.exposedCount(colorIndex)
    const exposedUnclaimed = board.unclaimedExposedCount(colorIndex)
    const remainingCount = board.remainingCountOf(colorIndex)
    const diagnosis = slotBlockReason({
      remaining: slot.remaining,
      inFlight,
      exposedTotal,
      exposedUnclaimed,
      remainingCount,
    })
    staged.push({
      slotIndex,
      stackId: slot.stack.id,
      colorIndex,
      colorHex: hexFor(colorIndex),
      remaining: slot.remaining,
      inFlight,
      exposedTotal,
      exposedUnclaimed,
      sampleExposedCoords: board.unclaimedExposedCoords(colorIndex).slice(0, 8),
      canLaunchNow: diagnosis.canLaunchNow,
      blockReason: diagnosis.blockReason,
    })
  })

  return {
    schema: DEBUG_SNAPSHOT_SCHEMA,
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    puzzle: {
      id: puzzle.id,
      title: puzzle.title,
      seed,
      gridSize: puzzle.gridSize,
      hueCount: puzzle.hueCount,
      elapsedSeconds,
      remainingPixels: board.remainingCount,
      totalPixels: board.size * board.size,
      outcome: engine.outcome,
    },
    palette: palette.map((color, index) => ({
      index,
      hex: paletteHex(color),
      rgb: rgb8(color.srgb),
      oklab: { ...color.oklab },
    })),
    staged,
    channels: engine.state.channels.map((channel) => ({
      remainingStacks: channel.length,
      topStacks: channel.slice(0, 8).map((stack) => ({
        id: stack.id,
        colorIndex: stack.colorIndex,
        colorHex: hexFor(stack.colorIndex),
        count: stack.count,
      })),
    })),
    activeTrips: engine.state.inFlight.map((trip) => ({
      id: trip.id,
      slot: trip.slot,
      stackID: trip.stackID,
      colorIndex: trip.colorIndex,
      target: { ...trip.target },
      phase: 'inFlight',
      progress: null,
    })),
    claimedCells,
    exposedByColor: palette.map((_, colorIndex) => ({
      colorIndex,
      hex: hexFor(colorIndex),
      remainingCount: board.remainingCountOf(colorIndex),
      exposedCount: board.exposedCount(colorIndex),
      unclaimedExposedCount: board.unclaimedExposedCount(colorIndex),
    })),
    grid: {
      size: board.size,
      cellsRle: encodeCellsRle(board.cells),
    },
  }
}

export function snapshotFilename(gridSize: number, capturedAt: string): string {
  const stamp = capturedAt.replace(/[:.]/g, '-')
  return `formica-snap-${gridSize}x${gridSize}-${stamp}.json`
}

export function snapshotJson(snapshot: DebugSnapshot): string {
  return `${JSON.stringify(snapshot, null, 2)}\n`
}
