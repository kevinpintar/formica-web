import { mixHash, SeededGenerator } from './rng'
import type { AntStack } from './types'
import { clampGridSize, type GridSize } from './types'

export interface StackSizeRange {
  targetMin: number
  targetMax: number
  hardCap: number
}

const STACK_SIZE_RANGES: Record<GridSize, StackSizeRange> = {
  32: { targetMin: 10, targetMax: 25, hardCap: 30 },
  48: { targetMin: 15, targetMax: 32, hardCap: 40 },
  64: { targetMin: 18, targetMax: 40, hardCap: 48 },
  96: { targetMin: 22, targetMax: 50, hardCap: 60 },
  128: { targetMin: 25, targetMax: 60, hardCap: 75 },
}

export function stackSizeRange(gridSize: number): StackSizeRange {
  return STACK_SIZE_RANGES[clampGridSize(gridSize)]
}

export function preferredStackCount(gridSize: number): number {
  const n = clampGridSize(gridSize)
  return Math.max(8, Math.round((n * n) / targetStackSize(n)))
}

export function targetStackSize(gridSize: number): number {
  const range = stackSizeRange(gridSize)
  return Math.max(4, Math.round((range.targetMin + range.targetMax) / 2))
}

export function maxStackSize(gridSize: number): number {
  return stackSizeRange(gridSize).hardCap
}

export function minStackSize(count: number): number {
  return count <= 1 ? 1 : 2
}

export function partitionStacks(counts: number[], gridSize: number, seed: bigint): AntStack[] {
  const rng = new SeededGenerator(mixHash(seed, BigInt(gridSize), 0x57acc0den))
  const stacks: AntStack[] = []
  let nextID = 0
  const range = stackSizeRange(gridSize)
  const target = targetStackSize(gridSize)
  const maxSize = range.hardCap

  for (let color = 0; color < counts.length; color += 1) {
    const count = counts[color]
    if (count <= 0) continue
    const sizes = split(count, target, range.targetMax, maxSize, rng)
    for (const size of sizes) {
      stacks.push({ id: nextID, colorIndex: color, count: size })
      nextID += 1
    }
  }
  return stacks
}

function split(
  count: number,
  target: number,
  targetMax: number,
  maxSize: number,
  rng: SeededGenerator,
): number[] {
  if (count <= 0) return []
  if (count <= Math.min(maxSize, targetMax)) {
    return [count]
  }

  const minSize = minStackSize(count)
  let stackCount = Math.max(2, Math.round(count / Math.max(1, target)))
  stackCount = Math.max(stackCount, Math.ceil(count / maxSize))
  const maxStacks = Math.max(1, Math.floor(count / minSize))
  stackCount = Math.min(stackCount, maxStacks)
  stackCount = Math.max(stackCount, Math.ceil(count / maxSize))

  const sizes = evenSizes(count, stackCount)
  jitterSizes(sizes, minSize, maxSize, rng)
  return enforceCap(sizes, maxSize, minSize)
}

function evenSizes(count: number, stackCount: number): number[] {
  const n = Math.max(1, stackCount)
  const sizes = new Array<number>(n).fill(Math.floor(count / n))
  let remainder = count % n
  let i = 0
  while (remainder > 0) {
    sizes[i % n] += 1
    remainder -= 1
    i += 1
  }
  return sizes.filter((size) => size > 0)
}

function jitterSizes(sizes: number[], minSize: number, maxSize: number, rng: SeededGenerator): void {
  if (sizes.length < 2) return
  const swaps = Math.min(sizes.length, 2 + rng.nextInt(sizes.length))
  for (let s = 0; s < swaps; s += 1) {
    const a = rng.nextInt(sizes.length)
    const b = rng.nextInt(sizes.length)
    if (a === b) continue
    if (sizes[a] > minSize && sizes[b] < maxSize) {
      sizes[a] -= 1
      sizes[b] += 1
    }
  }
}

function enforceCap(sizes: number[], maxSize: number, minSize: number): number[] {
  const next = [...sizes]
  let guard = 0
  while (guard < 10_000) {
    guard += 1
    const index = next.findIndex((size) => size > maxSize)
    if (index < 0) break
    const oversized = next[index]
    const pieces = Math.max(2, Math.ceil(oversized / maxSize))
    const splitSizes = evenSizes(oversized, pieces)
    next.splice(index, 1, ...splitSizes)
  }
  const cleaned = next.filter((size) => size >= minSize || size > 0)
  return cleaned.length > 0 ? cleaned : sizes
}
