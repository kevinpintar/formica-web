import { CLEARED } from './types'

const NEIGHBORS: Array<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]

export function picturePixelCount(size: number): number {
  return size * size
}

export function isPictureCoord(row: number, col: number, size: number): boolean {
  return row >= 0 && col >= 0 && row < size && col < size
}

export function isOnPictureEdge(row: number, col: number, size: number): boolean {
  return isPictureCoord(row, col, size) && (row === 0 || col === 0 || row === size - 1 || col === size - 1)
}

/**
 * Flood-fill exterior air starting from outside the picture bounds.
 * Cleared cells are walkable; remaining picture pixels are walls.
 * Returns a mask of cleared cells that are connected to the outside.
 */
export function floodExteriorAir(size: number, cells: ArrayLike<number>): Uint8Array {
  const exterior = new Uint8Array(size * size)
  const queue: number[] = []

  const enqueueIfOpen = (row: number, col: number) => {
    if (!isPictureCoord(row, col, size)) return
    const i = row * size + col
    if (exterior[i] === 1 || cells[i] !== CLEARED) return
    exterior[i] = 1
    queue.push(i)
  }

  for (let i = 0; i < size; i += 1) {
    enqueueIfOpen(0, i)
    enqueueIfOpen(size - 1, i)
    enqueueIfOpen(i, 0)
    enqueueIfOpen(i, size - 1)
  }

  let head = 0
  while (head < queue.length) {
    const i = queue[head]
    head += 1
    const row = Math.floor(i / size)
    const col = i % size
    for (const [dr, dc] of NEIGHBORS) enqueueIfOpen(row + dr, col + dc)
  }
  return exterior
}

export function isAdjacentToExteriorAir(
  size: number,
  exterior: Uint8Array,
  row: number,
  col: number,
): boolean {
  if (!isPictureCoord(row, col, size)) return false
  if (isOnPictureEdge(row, col, size)) return true
  for (const [dr, dc] of NEIGHBORS) {
    const nr = row + dr
    const nc = col + dc
    if (!isPictureCoord(nr, nc, size)) return true
    if (exterior[nr * size + nc] === 1) return true
  }
  return false
}

export function isExposedByExteriorAir(
  size: number,
  cells: ArrayLike<number>,
  row: number,
  col: number,
  exterior = floodExteriorAir(size, cells),
): boolean {
  if (!isPictureCoord(row, col, size)) return false
  if (cells[row * size + col] === CLEARED) return false
  return isAdjacentToExteriorAir(size, exterior, row, col)
}

export function computeExposedMask(size: number, cells: ArrayLike<number>): Uint8Array {
  const exterior = floodExteriorAir(size, cells)
  const exposed = new Uint8Array(size * size)
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (isExposedByExteriorAir(size, cells, row, col, exterior)) {
        exposed[row * size + col] = 1
      }
    }
  }
  return exposed
}

export function onionPeelDepths(size: number, cells: ArrayLike<number>): Int16Array {
  const working = Int16Array.from(cells)
  const depth = new Int16Array(size * size).fill(-1)
  let remaining = 0
  for (const cell of working) {
    if (cell !== CLEARED) remaining += 1
  }
  let wave = 0
  while (remaining > 0 && wave <= size * size) {
    const mask = computeExposedMask(size, working)
    let peeled = 0
    for (let i = 0; i < working.length; i += 1) {
      if (mask[i] === 1) {
        depth[i] = wave
        working[i] = CLEARED
        peeled += 1
        remaining -= 1
      }
    }
    if (peeled === 0) break
    wave += 1
  }
  return depth
}
