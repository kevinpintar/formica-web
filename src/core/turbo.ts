import type { GameState } from './rules'
import type { AntStack, GameOutcome, StagedStack } from './types'

export const TURBO_SPEED_MULTIPLIER = 3
export const TURBO_DISPATCH_FLOOR_MS = 30
export const TURBO_AUTO_PULL_INTERVAL_MS = 220
export const TURBO_MAX_IN_FLIGHT_SCALE = 2.75
export const TURBO_MAX_IN_FLIGHT_CAP = 24

export function nonEmptyChannelIndexes(channels: AntStack[][]): number[] {
  const indexes: number[] = []
  for (let index = 0; index < channels.length; index += 1) {
    if (channels[index].length > 0) indexes.push(index)
  }
  return indexes
}

export function hasTurboWork(channels: AntStack[][], staged: Array<StagedStack | null>): boolean {
  if (channels.some((channel) => channel.length > 0)) return true
  return staged.some((slot) => slot !== null)
}

export function isTurboActive(
  channels: AntStack[][],
  staged: Array<StagedStack | null>,
  outcome: GameOutcome,
): boolean {
  if (outcome !== 'playing') return false
  if (!hasTurboWork(channels, staged)) return false
  return nonEmptyChannelIndexes(channels).length <= 1
}

export function turboOutcomeFor(state: GameState): GameOutcome {
  if (state.board.remainingCount === 0) return 'won'
  if (state.inFlight.length > 0) return 'playing'
  if (state.slots.some((slot) => slot === null)) return 'playing'
  const canGather = state.slots.some(
    (slot) => slot !== null && slot.remaining > 0 && state.board.hasUnclaimedExposed(slot.stack.colorIndex),
  )
  return canGather ? 'playing' : 'lost'
}

export function getTurboAutoPullChannel(state: GameState, outcome: GameOutcome = turboOutcomeFor(state)): number | null {
  if (!isTurboActive(state.channels, state.slots, outcome)) return null
  const lanes = nonEmptyChannelIndexes(state.channels)
  if (lanes.length !== 1) return null
  const freeSlots = state.slots.reduce((count, slot) => count + (slot === null ? 1 : 0), 0)
  if (freeSlots < 1) return null
  const channelIndex = lanes[0]
  const top = state.channels[channelIndex][0]
  if (!top) return null
  const topColor = top.colorIndex
  const exposed = state.board.exposedCount(topColor) >= 1
  const noRescueBoosters = state.boosters.extraSlotUsed && state.boosters.magnetUsed
  if (freeSlots >= 2 || exposed || noRescueBoosters) return channelIndex
  return null
}

export function turboScaleMs(ms: number, turbo: boolean): number {
  if (!turbo) return ms
  return Math.max(1, Math.round(ms / TURBO_SPEED_MULTIPLIER))
}

export function turboDispatchIntervalMs(baseMs: number, turbo: boolean): number {
  if (!turbo) return baseMs
  return Math.max(TURBO_DISPATCH_FLOOR_MS, Math.round(baseMs / TURBO_SPEED_MULTIPLIER))
}

export function turboMaxInFlight(base: number, turbo: boolean): number {
  if (!turbo) return base
  return Math.min(TURBO_MAX_IN_FLIGHT_CAP, Math.max(base, Math.round(base * TURBO_MAX_IN_FLIGHT_SCALE)))
}
