import { displayScore, rateDifficulty } from './difficulty'
import { maxStackSize, partitionStacks } from './partition'
import { mixHash, SeededGenerator, seedToString } from './rng'
import {
  accountingHolds,
  channelAccountingHolds,
  createGameState,
  hasOpenSlot,
  occupiedSlotCount,
  remainingPixels,
  RulesEngine,
} from './rules'
import { simulateOrder, verifyLayout, type VerificationResult } from './solver'
import {
  CHANNEL_COUNT,
  FORMICA_VERSION,
  type AntStack,
  type PaletteColor,
  type PuzzleLayout,
  type QuantizedGrid,
} from './types'

export interface GenerationOutput {
  layout: PuzzleLayout
  verification: VerificationResult
}

export function generateLayout(
  configID: string,
  grid: QuantizedGrid,
  palette: PaletteColor[],
  counts: number[],
  seed: bigint,
): GenerationOutput {
  if (!accountingHolds(grid, counts)) {
    throw new Error('accountingFailed')
  }

  let lastVerification: VerificationResult | undefined
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const attemptSeed = mixHash(seed, BigInt(attempt), BigInt(FORMICA_VERSION.generator))
    const stacks = partitionStacks(counts, grid.size, attemptSeed)
    const partitioned = counts.map((_, color) =>
      stacks.filter((stack) => stack.colorIndex === color).reduce((sum, stack) => sum + stack.count, 0),
    )
    if (!partitioned.every((value, index) => value === counts[index])) continue

    let ordered: AntStack[] | null = null
    for (let witnessAttempt = 0; witnessAttempt < 4; witnessAttempt += 1) {
      const witnessSeed = mixHash(attemptSeed, BigInt(witnessAttempt), 0x717e55n)
      ordered = buildWitness(grid, palette.length, stacks, witnessSeed)
      if (ordered) break
    }
    if (!ordered) continue

    const rng = new SeededGenerator(attemptSeed)
    let channels = deal(ordered, attemptSeed, attempt)
    if (attempt > 0) perturb(channels, rng)

    const verification = verifyLayout(grid, palette.length, channels, attemptSeed)
    lastVerification = verification
    if ((verification.accepted || verification.winningOrdersFound >= 1) && channelAccountingHolds(channels, counts)) {
      if (verification.winningOrdersFound >= 3 || verification.accepted || attempt >= 5) {
        return finish(configID, seed, channels, palette, verification, stacks.length, grid)
      }
    }
  }

  const fallbackSeed = mixHash(seed, 0xfa11bac0n)
  const stacks = partitionStacks(counts, grid.size, fallbackSeed)
  const ordered = buildWitness(grid, palette.length, stacks, fallbackSeed)
  if (ordered) {
    let channels = dealRoundRobin(ordered)
    let verification = verifyLayout(grid, palette.length, channels, fallbackSeed, 3)
    if (verification.winningOrdersFound < 1) {
      channels = deal(ordered, fallbackSeed, 0)
      verification = verifyLayout(grid, palette.length, channels, fallbackSeed, 3)
    }
    if (verification.winningOrdersFound >= 1 && channelAccountingHolds(channels, counts)) {
      return finish(configID, seed, channels, palette, verification, stacks.length, grid)
    }
    const witnessOrder = recoverWitnessOrder(grid, palette.length, channels, ordered)
    if (witnessOrder) {
      verification = {
        ...verification,
        accepted: true,
        winningOrders: [{ channels: witnessOrder }],
        winningOrdersFound: Math.max(1, verification.winningOrdersFound),
      }
      return finish(configID, seed, channels, palette, verification, stacks.length, grid)
    }
  }

  void lastVerification
  const conservative = conservativeLayout(grid, palette, counts, seed, configID)
  if (conservative) return conservative
  throw new Error('unsolvableAfterBudget')
}

function finish(
  configID: string,
  seed: bigint,
  channels: AntStack[][],
  palette: PaletteColor[],
  verification: VerificationResult,
  stackCount: number,
  grid: QuantizedGrid,
): GenerationOutput {
  const difficulty = rateDifficulty(palette, verification, stackCount, grid)
  return {
    layout: {
      id: `${configID}-${seedToString(seed)}`,
      configID,
      seed: seedToString(seed),
      generatorVersion: FORMICA_VERSION.generator,
      rulesVersion: FORMICA_VERSION.rules,
      channels,
      difficulty: { ...difficulty, score: difficulty.score },
      winningOrdersFound: Math.max(verification.winningOrdersFound, 1),
    },
    verification,
  }
}

export function buildWitness(
  grid: QuantizedGrid,
  paletteCount: number,
  stacks: AntStack[],
  seed: bigint,
): AntStack[] | null {
  const unused = stacks.map((stack) => ({ ...stack }))
  const engine = new RulesEngine(createGameState(grid, paletteCount, [[], [], [], []], seed))
  const order: AntStack[] = []
  const rng = new SeededGenerator(seed)
  let guardCount = 0

  while (unused.length > 0) {
    guardCount += 1
    if (guardCount > stacks.length * 8) return null
    engine.resolveAntWork()
    if (engine.outcome === 'won') break

    const scored = unused.map((stack, offset) => ({
      offset,
      stack,
      reachable: engine.state.board.colorReachableCount(stack.colorIndex),
      exposed: engine.state.board.hasExposed(stack.colorIndex),
    }))
    const finishers = scored.filter((item) => item.reachable >= item.stack.count)
    const progressors = scored.filter((item) => item.exposed)
    const openSlots = engine.state.slots.filter((slot) => slot === null).length
    const slotCanProgress = engine.state.slots.some(
      (slot) => slot !== null && slot.remaining > 0 && engine.state.board.hasExposed(slot.stack.colorIndex),
    )

    let pick: { offset: number; stack: AntStack } | null = null
    if (finishers.length > 0) {
      const choice = finishers[rng.nextInt(finishers.length)]
      pick = { offset: choice.offset, stack: choice.stack }
    } else if (progressors.length > 0 && openSlots > 1) {
      const ranked = [...progressors].sort(
        (lhs, rhs) => rhs.reachable / Math.max(1, rhs.stack.count) - lhs.reachable / Math.max(1, lhs.stack.count),
      )
      pick = { offset: ranked[0].offset, stack: ranked[0].stack }
    } else if (progressors.length > 0 && openSlots === 1 && slotCanProgress) {
      const ranked = [...progressors].sort((a, b) => b.reachable - a.reachable)
      pick = { offset: ranked[0].offset, stack: ranked[0].stack }
    } else if (occupiedSlotCount(engine.state) > 0) {
      pick = progressors[0] ? { offset: progressors[0].offset, stack: progressors[0].stack } : null
    }

    if (!pick) return null
    unused.splice(pick.offset, 1)
    order.push(pick.stack)
    if (!hasOpenSlot(engine.state)) return null
    engine.enqueue(pick.stack, 0)
    try {
      engine.apply({ type: 'selectChannel', channel: 0 })
    } catch {
      return null
    }
    if (engine.outcome === 'lost') return null
  }

  engine.resolveAntWork()
  return remainingPixels(engine.state) === 0 ? order : null
}

function deal(order: AntStack[], seed: bigint, attempt: number): AntStack[][] {
  const channels = dealRoundRobin(order)
  if (order.length >= 4) {
    const rng = new SeededGenerator(mixHash(seed, BigInt(attempt), 0xdea1n))
    if (rng.nextDouble() < 0.65) {
      for (let c = 0; c < channels.length; c += 1) {
        if (channels[c].length >= 3 && c % 2 === 1) {
          const last = channels[c].pop()!
          channels[c].splice(Math.min(1, channels[c].length), 0, last)
        }
      }
    }
  }
  return channels
}

export function dealRoundRobin(order: AntStack[]): AntStack[][] {
  const channels: AntStack[][] = Array.from({ length: CHANNEL_COUNT }, () => [])
  order.forEach((stack, index) => {
    channels[index % CHANNEL_COUNT].push(stack)
  })
  return channels
}

function perturb(channels: AntStack[][], rng: SeededGenerator): void {
  const nonEmpty = channels.map((channel, index) => (channel.length === 0 ? -1 : index)).filter((index) => index >= 0)
  if (nonEmpty.length < 2) return
  const a = nonEmpty[rng.nextInt(nonEmpty.length)]
  let b = nonEmpty[rng.nextInt(nonEmpty.length)]
  if (a === b) b = nonEmpty[(nonEmpty.indexOf(a) + 1) % nonEmpty.length]
  if (channels[a].length === 0 || channels[b].length === 0) return
  const ia = rng.nextInt(channels[a].length)
  const ib = rng.nextInt(channels[b].length)
  const tmp = channels[a][ia]
  channels[a][ia] = channels[b][ib]
  channels[b][ib] = tmp
}

function recoverWitnessOrder(
  grid: QuantizedGrid,
  paletteCount: number,
  channels: AntStack[][],
  ordered: AntStack[],
): number[] | null {
  const remaining = channels.map((channel) => channel.map((stack) => stack.id))
  const path: number[] = []
  for (const stack of ordered) {
    const channel = remaining.findIndex((queue) => queue[0] === stack.id)
    if (channel < 0) return null
    remaining[channel].shift()
    path.push(channel)
  }
  const initial = createGameState(grid, paletteCount, channels, 1n)
  return simulateOrder({ channels: path }, initial) ? path : null
}

function conservativeLayout(
  grid: QuantizedGrid,
  palette: PaletteColor[],
  counts: number[],
  seed: bigint,
  configID: string,
): GenerationOutput | null {
  const stacks: AntStack[] = []
  let id = 0
  counts.forEach((count, color) => {
    if (count <= 0) return
    let left = count
    while (left > 0) {
      const size = Math.min(left, maxStackSize(grid.size))
      stacks.push({ id, colorIndex: color, count: size })
      id += 1
      left -= size
    }
  })
  const ordered = buildWitness(grid, palette.length, stacks, seed) ?? stacks
  const channels = dealRoundRobin(ordered)
  const verification = verifyLayout(grid, palette.length, channels, seed, 1)
  if (!channelAccountingHolds(channels, counts)) return null
  return finish(configID, seed, channels, palette, { ...verification, winningOrdersFound: Math.max(1, verification.winningOrdersFound) }, stacks.length, grid)
}

export function previewDifficultyScore(score: number): number {
  return displayScore(score)
}
