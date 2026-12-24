import type { PictureBoard } from './board'
import { floodExteriorAir, isPictureCoord } from './reachability'
import type { GridCoord } from './types'

export interface RoutePoint {
  row: number
  col: number
}

const NEIGHBORS: Array<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]

function key(row: number, col: number): string {
  return `${row},${col}`
}

function isOutsideRing(row: number, col: number, size: number): boolean {
  if (isPictureCoord(row, col, size)) return false
  return row >= -1 && col >= -1 && row <= size && col <= size
}

export function isAntWalkable(
  board: PictureBoard,
  exterior: Uint8Array,
  row: number,
  col: number,
): boolean {
  if (isOutsideRing(row, col, board.size)) return true
  if (!isPictureCoord(row, col, board.size)) return false
  return board.isCleared(row, col) && exterior[row * board.size + col] === 1
}

export function lairApproachCell(size: number): RoutePoint {
  return { row: size, col: Math.floor(size / 2) }
}

export function antRouteToPixel(board: PictureBoard, target: GridCoord): RoutePoint[] {
  const size = board.size
  const exterior = floodExteriorAir(size, board.cells)
  const start = lairApproachCell(size)
  const goals = new Set<string>()
  for (const [dr, dc] of NEIGHBORS) {
    const row = target.row + dr
    const col = target.col + dc
    if (isAntWalkable(board, exterior, row, col)) goals.add(key(row, col))
  }
  if (goals.size === 0) {
    return [start, { row: target.row, col: target.col }]
  }

  const prev = new Map<string, string | null>()
  const queue: RoutePoint[] = [start]
  prev.set(key(start.row, start.col), null)
  let found: RoutePoint | null = goals.has(key(start.row, start.col)) ? start : null
  let head = 0
  while (head < queue.length && !found) {
    const current = queue[head]
    head += 1
    for (const [dr, dc] of NEIGHBORS) {
      const row = current.row + dr
      const col = current.col + dc
      const id = key(row, col)
      if (prev.has(id) || !isAntWalkable(board, exterior, row, col)) continue
      prev.set(id, key(current.row, current.col))
      const next = { row, col }
      queue.push(next)
      if (goals.has(id)) {
        found = next
        break
      }
    }
  }

  const path: RoutePoint[] = []
  if (found) {
    let cursor: string | null = key(found.row, found.col)
    while (cursor) {
      const [row, col] = cursor.split(',').map(Number)
      path.push({ row, col })
      cursor = prev.get(cursor) ?? null
    }
    path.reverse()
  } else {
    path.push(start)
  }
  path.push({ row: target.row, col: target.col })
  return path
}

export function antRouteHome(board: PictureBoard, target: GridCoord): RoutePoint[] {
  const outbound = antRouteToPixel(board, target)
  return [...outbound].reverse()
}
