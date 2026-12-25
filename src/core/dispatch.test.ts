import { describe, expect, it } from 'vitest'
import { PictureBoard } from './board'
import { computeExposedMask } from './reachability'
import { RulesEngine } from './rules'
import { CLEARED } from './types'

function claimedWithoutTrip(engine: RulesEngine): Array<{ row: number; col: number }> {
  const flying = new Set(engine.state.inFlight.map((trip) => `${trip.target.row},${trip.target.col}`))
  const leaked: Array<{ row: number; col: number }> = []
  const { board } = engine.state
  for (let row = 0; row < board.size; row += 1) {
    for (let col = 0; col < board.size; col += 1) {
      if (board.isClaimed(row, col) && !flying.has(`${row},${col}`)) leaked.push({ row, col })
    }
  }
  return leaked
}

function exposureMismatches(board: PictureBoard): number {
  const mask = computeExposedMask(board.size, board.cells)
  let mismatches = 0
  for (let i = 0; i < board.cells.length; i += 1) {
    const row = Math.floor(i / board.size)
    const col = i % board.size
    if (board.isExposed(row, col) !== (mask[i] === 1)) mismatches += 1
  }
  return mismatches
}

describe('live dispatch, claims, and magnet pickup accounting', () => {
  it('keeps incremental exposure aligned with a fresh exterior BFS after peeling a checker edge', () => {
    const size = 16
    const cells = new Array<number>(size * size)
    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        const tile = (Math.floor(row / 4) + Math.floor(col / 4)) % 2
        cells[row * size + col] = tile === 0 ? 0 : 1
      }
    }
    const board = new PictureBoard(size, cells)
    expect(board.isExposed(0, 0)).toBe(true)
    expect(board.get(0, 0)).toBe(0)
    expect(board.isExposed(0, 4)).toBe(true)
    expect(board.get(0, 4)).toBe(1)

    for (let col = 0; col < size; col += 1) {
      if (board.isExposed(0, col)) board.clear({ row: 0, col })
    }
    expect(exposureMismatches(board)).toBe(0)
    expect(board.isExposed(1, 0)).toBe(true)
    expect(board.unclaimedExposedCount(0) + board.unclaimedExposedCount(1)).toBeGreaterThan(0)
  })

  it('lets a waiting slot launch after another slot pickup exposes its color', () => {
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
      [[{ id: 1, colorIndex: 0, count: 12 }], [{ id: 2, colorIndex: 1, count: 4 }], [], []],
      21n,
    )
    engine.placeChannel(1)
    engine.placeChannel(0)
    expect(engine.state.board.hasUnclaimedExposed(1)).toBe(false)

    const first = engine.collectAntBatch([0, 4], false)
    const dispatched = first.find((event) => event.type === 'antsDispatched')
    expect(dispatched && dispatched.type === 'antsDispatched' ? dispatched.trips.length : 0).toBeGreaterThan(0)
    engine.completePickups()
    expect(engine.state.board.hasUnclaimedExposed(1)).toBe(true)

    const second = engine.collectAntBatch([4, 0], false)
    const interior = second.find((event) => event.type === 'antsDispatched')
    expect(interior && interior.type === 'antsDispatched' ? interior.trips.length : 0).toBeGreaterThan(0)
    expect(interior && interior.type === 'antsDispatched' ? interior.trips.every((trip) => trip.colorIndex === 1) : false).toBe(
      true,
    )
  })

  it('does not leave claimed pixels or orphan in-flight ants after magnetizing a slot mid-trip', () => {
    const size = 4
    const cells = Array.from({ length: size * size }, () => 0)
    const engine = RulesEngine.fromLayout(
      { size, cells },
      1,
      [[{ id: 1, colorIndex: 0, count: 16 }], [], [], []],
      8n,
    )
    engine.placeChannel(0)
    engine.collectAntBatch([3], false)
    expect(engine.state.inFlight).toHaveLength(3)
    expect(engine.state.slots[0]?.remaining).toBe(13)

    engine.apply({ type: 'magnetClear', target: { kind: 'stuckSlot', index: 0 } })

    expect(claimedWithoutTrip(engine)).toEqual([])
    expect(engine.state.inFlight.every((trip) => engine.state.board.isClaimed(trip.target.row, trip.target.col))).toBe(true)
    if (engine.state.inFlight.length > 0) {
      expect(engine.state.slots[0]).not.toBeNull()
    }
    const remainingPixels = engine.state.board.remainingCount
    const slotRemaining = engine.state.slots[0]?.remaining ?? 0
    expect(slotRemaining + engine.state.inFlight.length).toBe(remainingPixels)
    expect(engine.state.board.cells.every((cell) => cell === CLEARED || cell === 0)).toBe(true)
  })

  it('does not double-spend remaining ants when magnet clears a slot that still has flyers', () => {
    const size = 3
    const cells = Array.from({ length: size * size }, () => 0)
    const engine = RulesEngine.fromLayout(
      { size, cells },
      1,
      [[{ id: 1, colorIndex: 0, count: 9 }], [], [], []],
      9n,
    )
    engine.placeChannel(0)
    engine.collectAntBatch([2], false)
    const remainingBefore = engine.state.slots[0]!.remaining
    const inFlightBefore = engine.state.inFlight.length
    expect(remainingBefore + inFlightBefore).toBe(9)

    engine.apply({ type: 'magnetClear', target: { kind: 'stuckSlot', index: 0 } })
    engine.completePickups()

    expect(engine.state.inFlight).toHaveLength(0)
    expect(claimedWithoutTrip(engine)).toEqual([])
    expect(engine.state.board.remainingCount).toBe(0)
    expect(engine.outcome).toBe('won')
  })
})
