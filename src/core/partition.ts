import { mixHash, SeededGenerator } from './rng'
import type { AntStack } from './types'
import { clampGridSize } from './types'

export function preferredStackCount(gridSize: number): number {
  switch (clampGridSize(gridSize)) {
    case 32:
      return 40
    case 48:
      return 68
    case 64:
      return 56
    case 96:
      return 66
    default:
      return 72
  }
}

export function targetStackSize(gridSize: number): number {
  const n = clampGridSize(gridSize)
  return Math.max(4, Math.floor((n * n) / preferredStackCount(n)))
}

export function maxStackSize(gridSize: number): number {
  const n = clampGridSize(gridSize)
  const scaled = Math.max(8, Math.floor((targetStackSize(n) * 5) / 4))
  if (n === 48) return Math.min(scaled, 36)
  return scaled
}

export function minStackSize(count: number): number {
  return count <= 1 ? 1 : 2
}

export function partitionStacks(counts: number[], gridSize: number, seed: bigint): AntStack[] {
  const rng = new SeededGenerator(mixHash(seed, BigInt(gridSize), 0x57acc0den))
  const stacks: AntStack[] = []
  let nextID = 0
  const total = Math.max(1, counts.reduce((sum, n) => sum + n, 0))
  const target = targetStackSize(gridSize)
  const maxSize = maxStackSize(gridSize)

  for (let color = 0; color < counts.length; color += 1) {
    const count = counts[color]
    if (count <= 0) continue
    const sizes = split(count, total, target, maxSize, rng)
    for (const size of sizes) {
      stacks.push({ id: nextID, colorIndex: color, count: size })
      nextID += 1
    }
  }
  return stacks
}

function split(count: number, total: number, target: number, maxSize: number, rng: SeededGenerator): number[] {
  if (count <= Math.max(2, Math.floor(target / 2))) {
    return [count]
  }

  const share = count / total
  let stackCount = Math.max(1, Math.round(count / target))
  if (share >= 0.18) stackCount = Math.max(stackCount, 3)
  if (share >= 0.32) stackCount = Math.max(stackCount, 4)
  const minSize = minStackSize(count)
  const maxStacks = Math.max(1, Math.floor(count / minSize))
  stackCount = Math.min(stackCount, maxStacks)
  stackCount = Math.max(1, stackCount)

  const sizes = new Array<number>(stackCount).fill(Math.floor(count / stackCount))
  let remainder = count % stackCount
  let i = 0
  while (remainder > 0) {
    sizes[i % stackCount] += 1
    remainder -= 1
    i += 1
  }

  if (stackCount >= 2) {
    const swaps = Math.min(stackCount, 3 + rng.nextInt(stackCount))
    for (let s = 0; s < swaps; s += 1) {
      const a = rng.nextInt(stackCount)
      const b = rng.nextInt(stackCount)
      if (a === b) continue
      if (sizes[a] > minSize && sizes[b] < maxSize) {
        sizes[a] -= 1
        sizes[b] += 1
      }
    }
  }

  for (let index = 0; index < sizes.length; index += 1) {
    if (sizes[index] > maxSize) {
      const extra = sizes[index] - maxSize
      sizes[index] = maxSize
      sizes.push(extra)
    }
  }

  const cleaned = sizes.filter((size) => size > 0)
  const sum = cleaned.reduce((acc, size) => acc + size, 0)
  if (sum !== count) {
    if (cleaned.length === 0) return [count]
    cleaned[cleaned.length - 1] += count - sum
    if (cleaned[cleaned.length - 1] <= 0) return [count]
  }
  return cleaned
}
