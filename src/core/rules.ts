import { PictureBoard } from './board'
import { mixHash, SeededGenerator } from './rng'
import {
  BASE_SLOT_COUNT,
  CHANNEL_COUNT,
  EXTRA_SLOT_COUNT,
  type AntStack,
  type AntTrip,
  type BoosterState,
  type GameEvent,
  type GameOutcome,
  type GridCoord,
  type MagnetTarget,
  type PlayerAction,
  type QuantizedGrid,
  type StagedStack,
} from './types'

export interface GameState {
  board: PictureBoard
  paletteCount: number
  channels: AntStack[][]
  slots: Array<StagedStack | null>
  boosters: BoosterState
  layoutSeed: bigint
  moves: number
  collected: number
}

export function emptyBoosters(): BoosterState {
  return { extraSlotUsed: false, shuffleCount: 0, magnetUsed: false }
}

export function slotCountFor(boosters: BoosterState): number {
  return boosters.extraSlotUsed ? EXTRA_SLOT_COUNT : BASE_SLOT_COUNT
}

export function extraSlotRemaining(boosters: BoosterState): number {
  return boosters.extraSlotUsed ? 0 : 1
}

export function shuffleRemaining(boosters: BoosterState): number {
  return boosters.shuffleCount > 0 ? 0 : 1
}

export function magnetRemaining(boosters: BoosterState): number {
  return boosters.magnetUsed ? 0 : 1
}

export function createGameState(
  grid: QuantizedGrid,
  paletteCount: number,
  channels: AntStack[][],
  layoutSeed: bigint,
): GameState {
  const boosters = emptyBoosters()
  return {
    board: PictureBoard.fromGrid(grid),
    paletteCount,
    channels: channels.map((channel) => channel.map((stack) => ({ ...stack }))),
    slots: Array.from({ length: slotCountFor(boosters) }, () => null),
    boosters,
    layoutSeed,
    moves: 0,
    collected: 0,
  }
}

export function cloneState(state: GameState): GameState {
  return {
    board: state.board.clone(),
    paletteCount: state.paletteCount,
    channels: state.channels.map((channel) => channel.map((stack) => ({ ...stack }))),
    slots: state.slots.map((slot) => (slot ? { stack: { ...slot.stack }, remaining: slot.remaining } : null)),
    boosters: { ...state.boosters },
    layoutSeed: state.layoutSeed,
    moves: state.moves,
    collected: state.collected,
  }
}

export function remainingPixels(state: GameState): number {
  return state.board.remainingCount
}

export function totalPixels(state: GameState): number {
  return state.board.size * state.board.size
}

export function occupiedSlotCount(state: GameState): number {
  return state.slots.reduce((count, slot) => count + (slot ? 1 : 0), 0)
}

export function hasOpenSlot(state: GameState): boolean {
  return state.slots.some((slot) => slot === null)
}

export function queuedStackCount(state: GameState): number {
  return state.channels.reduce((count, channel) => count + channel.length, 0)
}

export function leftmostOpenSlot(state: GameState): number {
  return state.slots.findIndex((slot) => slot === null)
}

export function accountingHolds(grid: QuantizedGrid, counts: number[]): boolean {
  if (counts.reduce((sum, n) => sum + n, 0) !== grid.size * grid.size) return false
  const recomputed = new Array<number>(counts.length).fill(0)
  for (const cell of grid.cells) {
    if (cell >= counts.length) return false
    recomputed[cell] += 1
  }
  return recomputed.every((value, index) => value === counts[index])
}

export function channelAccountingHolds(channels: AntStack[][], counts: number[]): boolean {
  const sums = new Array<number>(counts.length).fill(0)
  for (const channel of channels) {
    for (const stack of channel) {
      if (stack.colorIndex < 0 || stack.colorIndex >= counts.length || stack.count <= 0) return false
      sums[stack.colorIndex] += stack.count
    }
  }
  return sums.every((value, index) => value === counts[index])
}

export class RulesEngine {
  state: GameState

  constructor(state: GameState, clone = false) {
    this.state = clone ? cloneState(state) : state
  }

  static fromLayout(grid: QuantizedGrid, paletteCount: number, channels: AntStack[][], seed: bigint): RulesEngine {
    return new RulesEngine(createGameState(grid, paletteCount, channels, seed))
  }

  get outcome(): GameOutcome {
    if (remainingPixels(this.state) === 0) return 'won'
    if (this.isLost) return 'lost'
    return 'playing'
  }

  get isLost(): boolean {
    if (remainingPixels(this.state) === 0) return false
    const progressPossible = this.state.slots.some(
      (slot) =>
        slot !== null &&
        (slot.remaining <= 0 || (slot.remaining > 0 && this.state.board.hasExposed(slot.stack.colorIndex))),
    )
    if (progressPossible) return false
    if (!hasOpenSlot(this.state)) return true
    if (queuedStackCount(this.state) === 0 && occupiedSlotCount(this.state) > 0) return true
    return false
  }

  legalActions(): PlayerAction[] {
    if (this.outcome !== 'playing') return []
    const actions: PlayerAction[] = []
    if (hasOpenSlot(this.state)) {
      for (let channel = 0; channel < this.state.channels.length; channel += 1) {
        if (this.state.channels[channel].length > 0) {
          actions.push({ type: 'selectChannel', channel })
        }
      }
    }
    if (!this.state.boosters.extraSlotUsed) actions.push({ type: 'extraSlot' })
    if (this.state.boosters.shuffleCount === 0 && queuedStackCount(this.state) >= 2) {
      actions.push({ type: 'shuffleChannels' })
    }
    if (!this.state.boosters.magnetUsed) {
      this.state.slots.forEach((slot, index) => {
        if (slot && slot.remaining > 0 && !this.state.board.hasExposed(slot.stack.colorIndex)) {
          actions.push({ type: 'magnetClear', target: { kind: 'stuckSlot', index } })
        }
      })
      const remaining = this.state.board.remainingCounts(this.state.paletteCount)
      for (let color = 0; color < this.state.paletteCount; color += 1) {
        if (remaining[color] > 0) {
          actions.push({ type: 'magnetClear', target: { kind: 'color', color } })
        }
      }
    }
    return actions
  }

  apply(action: PlayerAction): GameEvent[] {
    if (this.outcome !== 'playing') throw new Error('gameAlreadyEnded')
    const events: GameEvent[] = []
    switch (action.type) {
      case 'selectChannel':
        this.selectChannel(action.channel, events, true)
        break
      case 'extraSlot':
        this.applyExtraSlot(events)
        break
      case 'shuffleChannels':
        this.applyShuffle(events)
        break
      case 'magnetClear':
        this.applyMagnet(action.target, events)
        break
    }
    this.appendTerminalEvents(events)
    return events
  }

  enqueue(stack: AntStack, channel: number): void {
    this.state.channels[channel].push({ ...stack })
  }

  resolveAntWork(): GameEvent[] {
    const events: GameEvent[] = []
    this.resolve(events)
    this.appendTerminalEvents(events)
    return events
  }

  placeChannel(channel: number): GameEvent[] {
    if (this.outcome !== 'playing') throw new Error('gameAlreadyEnded')
    const events: GameEvent[] = []
    this.selectChannel(channel, events, false)
    return events
  }

  collectOneWave(clearFinished = true): GameEvent[] {
    const events: GameEvent[] = []
    this.resolveOnce(events, clearFinished)
    return events
  }

  clearFinishedSlots(): GameEvent[] {
    const events: GameEvent[] = []
    this.state.slots.forEach((staged, slotIndex) => {
      if (staged && staged.remaining <= 0) {
        this.state.slots[slotIndex] = null
        events.push({ type: 'stackCleared', slot: slotIndex, stackID: staged.stack.id })
      }
    })
    return events
  }

  settleOutcome(): GameEvent[] {
    const events: GameEvent[] = []
    this.appendTerminalEvents(events)
    return events
  }

  mostBlockedSlot(): number {
    let best = -1
    let bestScore = -1
    this.state.slots.forEach((slot, index) => {
      if (!slot || slot.remaining <= 0) return
      const exposed = this.state.board.exposedCount(slot.stack.colorIndex)
      const blocked = exposed === 0 ? 1000 + slot.remaining : Math.max(0, slot.remaining - exposed)
      if (blocked > bestScore) {
        bestScore = blocked
        best = index
      }
    })
    return best
  }

  private selectChannel(channel: number, events: GameEvent[], resolveNow: boolean): void {
    if (channel < 0 || channel >= this.state.channels.length) throw new Error('invalidChannel')
    if (this.state.channels[channel].length === 0) throw new Error('emptyChannel')
    const slot = leftmostOpenSlot(this.state)
    if (slot < 0) throw new Error('noOpenSlot')
    const stack = this.state.channels[channel].shift()!
    this.state.slots[slot] = { stack, remaining: stack.count }
    this.state.moves += 1
    events.push({ type: 'stackMovedToSlot', stack, channel, slot })
    if (resolveNow) this.resolve(events)
  }

  private applyExtraSlot(events: GameEvent[]): void {
    if (this.state.boosters.extraSlotUsed) throw new Error('extraSlotAlreadyUsed')
    this.state.boosters.extraSlotUsed = true
    this.state.slots.push(null)
    events.push({ type: 'extraSlotAdded' })
  }

  private applyShuffle(events: GameEvent[]): void {
    if (this.state.boosters.shuffleCount !== 0 || queuedStackCount(this.state) < 2) {
      throw new Error('shuffleUnavailable')
    }
    const queued: AntStack[] = []
    for (const channel of this.state.channels) queued.push(...channel)
    const rng = new SeededGenerator(mixHash(this.state.layoutSeed, BigInt(this.state.boosters.shuffleCount + 1), 0x51f11e00n))
    rng.shuffle(queued)
    const dealt: AntStack[][] = Array.from({ length: CHANNEL_COUNT }, () => [])
    queued.forEach((stack, index) => {
      dealt[index % CHANNEL_COUNT].push(stack)
    })
    this.state.channels = dealt
    this.state.boosters.shuffleCount += 1
    events.push({ type: 'channelsShuffled' })
  }

  private applyMagnet(target: MagnetTarget, events: GameEvent[]): void {
    if (this.state.boosters.magnetUsed) throw new Error('magnetAlreadyUsed')
    if (target.kind === 'stuckSlot') this.magnetStuckSlot(target.index, events)
    else this.magnetColor(target.color, events)
    this.state.boosters.magnetUsed = true
    events.push({ type: 'magnetApplied', target })
    this.resolve(events)
  }

  private magnetStuckSlot(index: number, events: GameEvent[]): void {
    const staged = this.state.slots[index]
    if (!staged || staged.remaining <= 0) throw new Error('invalidMagnetTarget')
    const color = staged.stack.colorIndex
    let remaining = staged.remaining
    const collected: GridCoord[] = []
    for (const coord of this.state.board.exposedCoords(color)) {
      if (remaining <= 0) break
      this.state.board.clear(coord)
      collected.push(coord)
      remaining -= 1
    }
    if (remaining > 0) {
      for (const coord of this.state.board.remainingCoords(color)) {
        if (remaining <= 0) break
        this.state.board.clear(coord)
        collected.push(coord)
        remaining -= 1
      }
    }
    staged.remaining = remaining
    this.state.collected += collected.length
    if (collected.length > 0) events.push({ type: 'pixelsCollected', coords: collected })
    if (staged.remaining <= 0) {
      this.state.slots[index] = null
      events.push({ type: 'stackCleared', slot: index, stackID: staged.stack.id })
    }
  }

  private magnetColor(color: number, events: GameEvent[]): void {
    if (color < 0 || color >= this.state.paletteCount) throw new Error('invalidMagnetTarget')
    const coords = this.state.board.remainingCoords(color)
    if (coords.length === 0) throw new Error('invalidMagnetTarget')
    for (const coord of coords) this.state.board.clear(coord)
    this.state.collected += coords.length
    events.push({ type: 'pixelsCollected', coords })
    this.state.slots.forEach((staged, index) => {
      if (staged && staged.stack.colorIndex === color) {
        this.state.slots[index] = null
        events.push({ type: 'stackCleared', slot: index, stackID: staged.stack.id })
      }
    })
    for (let channel = 0; channel < this.state.channels.length; channel += 1) {
      this.state.channels[channel] = this.state.channels[channel].filter((stack) => stack.colorIndex !== color)
    }
  }

  private resolve(events: GameEvent[]): void {
    let progressed = true
    while (progressed) {
      progressed = this.resolveOnce(events, true)
    }
  }

  private resolveOnce(events: GameEvent[], clearFinished: boolean): boolean {
    const trips: AntTrip[] = []
    const collected: GridCoord[] = []
    const cleared: Array<[number, number]> = []
    let progressed = false
    for (let slotIndex = 0; slotIndex < this.state.slots.length; slotIndex += 1) {
      const staged = this.state.slots[slotIndex]
      if (!staged || staged.remaining <= 0) continue
      while (staged.remaining > 0) {
        const targets = this.state.board.exposedCoords(staged.stack.colorIndex)
        if (targets.length === 0) break
        const take = Math.min(staged.remaining, targets.length)
        for (let i = 0; i < take; i += 1) {
          const coord = targets[i]
          this.state.board.clear(coord)
          trips.push({
            slot: slotIndex,
            stackID: staged.stack.id,
            colorIndex: staged.stack.colorIndex,
            target: coord,
          })
          collected.push(coord)
          staged.remaining -= 1
          this.state.collected += 1
          progressed = true
        }
      }
      if (staged.remaining <= 0 && clearFinished) {
        this.state.slots[slotIndex] = null
        cleared.push([slotIndex, staged.stack.id])
        progressed = true
      }
    }
    if (trips.length > 0) {
      events.push({ type: 'antsDispatched', trips })
      events.push({ type: 'pixelsCollected', coords: collected })
    }
    for (const [slot, stackID] of cleared) {
      events.push({ type: 'stackCleared', slot, stackID })
    }
    return progressed
  }

  private appendTerminalEvents(events: GameEvent[]): void {
    if (this.outcome === 'won' && !events.some((event) => event.type === 'won')) {
      events.push({ type: 'won' })
    }
    if (this.outcome === 'lost' && !events.some((event) => event.type === 'lost')) {
      events.push({ type: 'lost' })
    }
  }
}
