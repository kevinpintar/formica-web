import { mixHash, SeededGenerator } from './rng'
import { cloneState, hasOpenSlot, RulesEngine, type GameState } from './rules'
import type { AntStack, QuantizedGrid } from './types'

export interface WinningOrder {
  channels: number[]
}

export interface VerificationResult {
  accepted: boolean
  winningOrders: WinningOrder[]
  winningOrdersFound: number
  legalOrdersExplored: number
  method: string
  minFreeSlotsOnWin: number
  slotPressure: number
  branchingSafety: number
  distinctWinningFirstMoves: number
}

type PlayPolicy = 'finishFirst' | 'avoidTightSlots' | 'preferExposed' | 'roundRobinSafe'

export function minimumWinningOrders(stackCount: number): number {
  return Math.max(3, Math.floor(stackCount / 4))
}

export function verifyLayout(
  grid: QuantizedGrid,
  paletteCount: number,
  channels: AntStack[][],
  seed: bigint,
  requiredOrders?: number,
): VerificationResult {
  const stackCount = channels.reduce((sum, channel) => sum + channel.length, 0)
  const needed = requiredOrders ?? Math.min(minimumWinningOrders(stackCount), 12)
  const initial = RulesEngine.fromLayout(grid, paletteCount, channels, seed).state
  if (stackCount <= 8) {
    return exactSearch(initial, Math.min(needed, 8))
  }
  return sampledSearch(initial, needed, seed)
}

export function simulateOrder(order: WinningOrder, initial: GameState): boolean {
  const engine = new RulesEngine(cloneState(initial))
  for (const channel of order.channels) {
    if (engine.outcome !== 'playing') return engine.outcome === 'won'
    try {
      engine.apply({ type: 'selectChannel', channel })
    } catch {
      return false
    }
  }
  return engine.outcome === 'won'
}

function selectableChannels(state: GameState): number[] {
  if (!hasOpenSlot(state)) return []
  const channels: number[] = []
  for (let i = 0; i < state.channels.length; i += 1) {
    if (state.channels[i].length > 0) channels.push(i)
  }
  return channels
}

function exactSearch(initial: GameState, needed: number): VerificationResult {
  const winning: WinningOrder[] = []
  let legal = 0
  let minFree = initial.slots.length
  const seenWins = new Set<string>()
  let nodes = 0
  const nodeBudget = 20_000

  const dfs = (engine: RulesEngine, path: number[], freeMin: number) => {
    if (winning.length >= needed && winning.length >= 8) return
    nodes += 1
    if (nodes > nodeBudget) return
    if (engine.outcome === 'won') {
      const key = path.join(',')
      if (!seenWins.has(key)) {
        seenWins.add(key)
        winning.push({ channels: path })
        minFree = Math.min(minFree, freeMin)
      }
      return
    }
    if (engine.outcome === 'lost') return
    const moves = selectableChannels(engine.state)
    legal += Math.max(1, moves.length)
    for (const channel of moves) {
      const next = new RulesEngine(cloneState(engine.state))
      try {
        next.apply({ type: 'selectChannel', channel })
      } catch {
        continue
      }
      const free = next.state.slots.filter((slot) => slot === null).length
      dfs(next, [...path, channel], Math.min(freeMin, free))
    }
  }

  dfs(new RulesEngine(cloneState(initial)), [], initial.slots.length)
  const confirmed = winning.filter((order) => simulateOrder(order, initial))
  const firstMoves = new Set(confirmed.map((order) => order.channels[0]).filter((value) => value !== undefined))
  const ratioSafety = legal === 0 ? 0 : confirmed.length / Math.max(legal, 1)
  return {
    accepted: confirmed.length >= needed,
    winningOrders: confirmed,
    winningOrdersFound: confirmed.length,
    legalOrdersExplored: Math.max(legal, confirmed.length),
    method: 'exact',
    minFreeSlotsOnWin: minFree,
    slotPressure: 1 - minFree / initial.slots.length,
    branchingSafety: Math.min(1, Math.max(0, ratioSafety * 4)),
    distinctWinningFirstMoves: firstMoves.size,
  }
}

function sampledSearch(initial: GameState, needed: number, seed: bigint): VerificationResult {
  const found: WinningOrder[] = []
  const seen = new Set<string>()
  let legalExplored = 0
  let decisionPoints = 0
  let tightSlots = 0
  const safeFractions: number[] = []
  let minFree = initial.slots.length

  const record = (order: WinningOrder, engine: RulesEngine) => {
    const key = order.channels.join(',')
    if (seen.has(key)) return
    if (!simulateOrder(order, initial)) return
    seen.add(key)
    found.push(order)
    const free = engine.state.slots.filter((slot) => slot === null).length
    minFree = Math.min(minFree, free)
  }

  const policies: PlayPolicy[] = ['finishFirst', 'avoidTightSlots', 'preferExposed', 'roundRobinSafe']
  policies.forEach((policy, index) => {
    const order = playout(initial, policy, mixHash(seed, BigInt(index), 0xa11cen))
    if (!order) return
    const engine = new RulesEngine(cloneState(initial))
    for (const channel of order.channels) {
      try {
        engine.apply({ type: 'selectChannel', channel })
      } catch {
        break
      }
    }
    record(order, engine)
  })

  const rng = new SeededGenerator(mixHash(seed, 0xc0ffeen, BigInt(needed)))
  const playoutBudget = 28
  for (let i = 0; i < playoutBudget; i += 1) {
    const policy = policies[i % policies.length]
    const traced = tracedPlayout(initial, policy, rng)
    if (traced) {
      legalExplored += traced.legalMoves
      decisionPoints += traced.decisions
      tightSlots += traced.tightDecisions
      safeFractions.push(traced.safeFraction)
      if (traced.won) {
        const engine = new RulesEngine(cloneState(initial))
        for (const channel of traced.order.channels) {
          try {
            engine.apply({ type: 'selectChannel', channel })
          } catch {
            break
          }
        }
        record(traced.order, engine)
      }
    }
    if (found.length >= needed && i > 12) break
  }

  const opening = selectableChannels(initial)
  for (const first of opening) {
    const engine = new RulesEngine(cloneState(initial))
    try {
      engine.apply({ type: 'selectChannel', channel: first })
    } catch {
      continue
    }
    if (engine.outcome === 'won') {
      record({ channels: [first] }, engine)
      continue
    }
    const localRNG = new SeededGenerator(mixHash(seed, BigInt(first + 3), 0xbeefn))
    for (const policy of policies) {
      const rest = playout(engine.state, policy, localRNG.next())
      if (rest) {
        record({ channels: [first, ...rest.channels] }, engine)
      }
    }
  }

  const confirmed = found.filter((order) => simulateOrder(order, initial))
  const firstMoves = new Set(confirmed.map((order) => order.channels[0]).filter((value) => value !== undefined))
  let accepted = confirmed.length >= needed
  if (opening.length >= 2 && firstMoves.size < 2) {
    accepted = false
  }

  const slotPressure = decisionPoints === 0 ? 0.35 : tightSlots / decisionPoints
  const branching = safeFractions.length === 0 ? 0.45 : safeFractions.reduce((a, b) => a + b, 0) / safeFractions.length

  return {
    accepted,
    winningOrders: confirmed,
    winningOrdersFound: confirmed.length,
    legalOrdersExplored: Math.max(legalExplored, confirmed.length),
    method: 'sampled',
    minFreeSlotsOnWin: minFree,
    slotPressure,
    branchingSafety: branching,
    distinctWinningFirstMoves: firstMoves.size,
  }
}

function chooseChannel(engine: RulesEngine, policy: PlayPolicy, rng: SeededGenerator): number | null {
  const moves = selectableChannels(engine.state)
  if (moves.length === 0) return null
  const scored = moves.map((channel) => {
    const stack = engine.state.channels[channel][0]
    const reachable = engine.state.board.colorReachableCount(stack.colorIndex)
    const exposed = engine.state.board.exposedCount(stack.colorIndex)
    const finishes = reachable >= stack.count
    return { channel, stack, reachable, exposed, finishes }
  })

  if (policy === 'finishFirst') {
    const finishers = scored.filter((item) => item.finishes)
    if (finishers.length > 0) {
      finishers.sort((a, b) => b.reachable - a.reachable)
      return finishers[0].channel
    }
  }
  if (policy === 'avoidTightSlots') {
    const open = engine.state.slots.filter((slot) => slot === null).length
    if (open <= 1) {
      const finishers = scored.filter((item) => item.finishes)
      if (finishers.length > 0) return finishers[0].channel
    }
  }
  if (policy === 'preferExposed') {
    const exposed = scored.filter((item) => item.exposed > 0)
    if (exposed.length > 0) {
      exposed.sort((a, b) => b.exposed - a.exposed)
      return exposed[0].channel
    }
  }
  if (policy === 'roundRobinSafe') {
    const safe = scored.filter((item) => item.finishes || item.exposed > 0)
    if (safe.length > 0) return safe[rng.nextInt(safe.length)].channel
  }
  const progress = scored.filter((item) => item.exposed > 0)
  if (progress.length > 0) return progress[rng.nextInt(progress.length)].channel
  return scored[rng.nextInt(scored.length)].channel
}

function stackMoveBudget(state: GameState): number {
  const queued = state.channels.reduce((sum, channel) => sum + channel.length, 0)
  const staged = state.slots.reduce((sum, slot) => sum + (slot ? 1 : 0), 0)
  return (queued + staged) * 3
}

function playout(initial: GameState, policy: PlayPolicy, seed: bigint): WinningOrder | null {
  const engine = new RulesEngine(cloneState(initial))
  const rng = new SeededGenerator(seed)
  const order: number[] = []
  let guard = 0
  const moveBudget = Math.max(400, stackMoveBudget(initial))
  while (engine.outcome === 'playing' && guard < moveBudget) {
    guard += 1
    const channel = chooseChannel(engine, policy, rng)
    if (channel === null) break
    try {
      engine.apply({ type: 'selectChannel', channel })
    } catch {
      break
    }
    order.push(channel)
  }
  return engine.outcome === 'won' ? { channels: order } : null
}

function tracedPlayout(
  initial: GameState,
  policy: PlayPolicy,
  rng: SeededGenerator,
): { order: WinningOrder; won: boolean; legalMoves: number; decisions: number; tightDecisions: number; safeFraction: number } | null {
  const engine = new RulesEngine(cloneState(initial))
  const order: number[] = []
  let legalMoves = 0
  let decisions = 0
  let tightDecisions = 0
  let safeSum = 0
  let guard = 0
  const moveBudget = Math.max(400, stackMoveBudget(initial))
  while (engine.outcome === 'playing' && guard < moveBudget) {
    guard += 1
    const moves = selectableChannels(engine.state)
    legalMoves += moves.length
    decisions += 1
    const occupied = engine.state.slots.filter((slot) => slot !== null).length
    if (occupied >= 4) tightDecisions += 1
    const safe = moves.filter((channel) => {
      const stack = engine.state.channels[channel][0]
      return engine.state.board.hasExposed(stack.colorIndex)
    }).length
    safeSum += moves.length === 0 ? 0 : safe / moves.length
    const channel = chooseChannel(engine, policy, rng)
    if (channel === null) break
    try {
      engine.apply({ type: 'selectChannel', channel })
    } catch {
      break
    }
    order.push(channel)
  }
  return {
    order: { channels: order },
    won: engine.outcome === 'won',
    legalMoves,
    decisions,
    tightDecisions,
    safeFraction: decisions === 0 ? 0 : safeSum / decisions,
  }
}
