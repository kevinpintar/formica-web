import { describe, expect, it } from 'vitest'
import { createGameState, type GameState } from './rules'
import {
  getTurboAutoPullChannel,
  isTurboActive,
  turboDispatchIntervalMs,
  turboMaxInFlight,
} from './turbo'
import type { AntStack, StagedStack } from './types'

const BURIED_GRID = {
  size: 4,
  cells: [0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0],
}

function stack(id: number, colorIndex: number, count = 4): AntStack {
  return { id, colorIndex, count }
}

function staged(id: number, colorIndex: number, remaining = 4): StagedStack {
  return { stack: stack(id, colorIndex, remaining), remaining }
}

function channelsWithCounts(counts: number[]): AntStack[][] {
  return counts.map((count, channel) =>
    Array.from({ length: count }, (_, index) => stack(channel * 10 + index + 1, 0, 4)),
  )
}

function makeState(options: {
  channels: AntStack[][]
  slots?: Array<StagedStack | null>
  extraSlotUsed?: boolean
  magnetUsed?: boolean
}): GameState {
  const state = createGameState(BURIED_GRID, 2, options.channels, 1n)
  if (options.slots) state.slots = options.slots
  if (options.extraSlotUsed) state.boosters.extraSlotUsed = true
  if (options.magnetUsed) state.boosters.magnetUsed = true
  return state
}

describe('isTurboActive', () => {
  const idleSlots: Array<StagedStack | null> = [null, null, null, null, null]

  it('stays off while 4, 3, or 2 lanes still have stacks', () => {
    expect(isTurboActive(channelsWithCounts([2, 2, 2, 2]), idleSlots, 'playing')).toBe(false)
    expect(isTurboActive(channelsWithCounts([3, 1, 2, 0]), idleSlots, 'playing')).toBe(false)
    expect(isTurboActive(channelsWithCounts([4, 0, 1, 0]), idleSlots, 'playing')).toBe(false)
  })

  it('turns on with a single remaining lane or with empty lanes and staged ants', () => {
    expect(isTurboActive(channelsWithCounts([5, 0, 0, 0]), idleSlots, 'playing')).toBe(true)
    expect(isTurboActive(channelsWithCounts([0, 0, 3, 0]), [staged(9, 0), null, null, null, null], 'playing')).toBe(
      true,
    )
    expect(
      isTurboActive(channelsWithCounts([0, 0, 0, 0]), [staged(9, 1), null, null, null, null], 'playing'),
    ).toBe(true)
  })

  it('stays off when every lane is empty and no staged stacks remain', () => {
    expect(isTurboActive(channelsWithCounts([0, 0, 0, 0]), idleSlots, 'playing')).toBe(false)
  })

  it('stays off after a win or a loss even if a lane remains', () => {
    const leftover = channelsWithCounts([2, 0, 0, 0])
    expect(isTurboActive(leftover, idleSlots, 'won')).toBe(false)
    expect(isTurboActive(leftover, [staged(3, 1), staged(4, 1), staged(5, 1), staged(6, 1), staged(7, 1)], 'lost')).toBe(
      false,
    )
  })
})

describe('getTurboAutoPullChannel', () => {
  it('pulls from the sole remaining lane while two or more staging slots are open', () => {
    const state = makeState({
      channels: [[stack(1, 1)], [], [], []],
      slots: [staged(20, 0), null, null, null, null],
    })
    expect(getTurboAutoPullChannel(state)).toBe(0)
  })

  it('stops auto-pulling when every staging slot is full', () => {
    const state = makeState({
      channels: [[stack(1, 0)], [], [], []],
      slots: [staged(20, 0), staged(21, 0), staged(22, 0), staged(23, 0), staged(24, 0)],
    })
    expect(getTurboAutoPullChannel(state)).toBe(null)
  })

  it('holds the final slot when the top color is buried and a rescue booster remains', () => {
    const buriedTop = makeState({
      channels: [[stack(1, 1)], [], [], []],
      slots: [staged(20, 0), staged(21, 0), staged(22, 0), staged(23, 0), null],
    })
    expect(buriedTop.board.exposedCount(1)).toBe(0)
    expect(getTurboAutoPullChannel(buriedTop)).toBe(null)

    const extraStillAvailable = makeState({
      channels: [[stack(1, 1)], [], [], []],
      slots: [staged(20, 0), staged(21, 0), staged(22, 0), staged(23, 0), null],
      magnetUsed: true,
    })
    expect(getTurboAutoPullChannel(extraStillAvailable)).toBe(null)
  })

  it('still pulls the final slot when the top color is exposed', () => {
    const state = makeState({
      channels: [[], [stack(1, 0)], [], []],
      slots: [staged(20, 1), staged(21, 1), staged(22, 1), staged(23, 1), null],
    })
    expect(state.board.exposedCount(0)).toBeGreaterThan(0)
    expect(getTurboAutoPullChannel(state)).toBe(1)
  })

  it('still pulls the final slot when Extra Slot and Magnet are both spent', () => {
    const state = makeState({
      channels: [[], [], [], [stack(1, 1)]],
      slots: [staged(20, 0), staged(21, 0), staged(22, 0), staged(23, 0), null],
      extraSlotUsed: true,
      magnetUsed: true,
    })
    expect(state.board.exposedCount(1)).toBe(0)
    expect(getTurboAutoPullChannel(state)).toBe(3)
  })

  it('does not auto-pull while two or more lanes still have stacks', () => {
    const state = makeState({
      channels: [[stack(1, 0)], [stack(2, 0)], [], []],
    })
    expect(getTurboAutoPullChannel(state)).toBe(null)
  })
})

describe('turbo pacing helpers', () => {
  it('shortens dispatch toward a 30ms floor and raises in-flight caps within a mobile budget', () => {
    expect(turboDispatchIntervalMs(150, true)).toBe(50)
    expect(turboDispatchIntervalMs(95, true)).toBe(32)
    expect(turboDispatchIntervalMs(80, true)).toBe(30)
    expect(turboMaxInFlight(10, true)).toBe(24)
    expect(turboMaxInFlight(3, true)).toBe(8)
    expect(turboMaxInFlight(10, false)).toBe(10)
  })
})
