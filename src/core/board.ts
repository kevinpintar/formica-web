import {
  computeExposedMask,
  floodExteriorAir,
  isOnPictureEdge,
  isPictureCoord,
  picturePixelCount,
} from './reachability'
import { CLEARED, type GridCoord, type QuantizedGrid } from './types'

export function isOnBorder(row: number, col: number, size: number): boolean {
  return isOnPictureEdge(row, col, size)
}

export class PictureBoard {
  size: number
  cells: Int16Array
  remainingCount: number
  private exposed: Uint8Array
  private exterior: Uint8Array
  private claimed: Uint8Array
  private remainingByColor: Int32Array
  private exposedCountByColor: Int32Array
  private exposedCellsByColor: number[][]

  constructor(size: number, cells: ArrayLike<number>) {
    if (cells.length !== picturePixelCount(size)) {
      throw new Error('Board cells must fill the square grid')
    }
    this.size = size
    this.cells = Int16Array.from(cells)
    this.remainingCount = 0
    this.exposed = new Uint8Array(cells.length)
    this.exterior = new Uint8Array(cells.length)
    this.claimed = new Uint8Array(cells.length)
    this.remainingByColor = new Int32Array(256)
    this.exposedCountByColor = new Int32Array(256)
    this.exposedCellsByColor = Array.from({ length: 256 }, () => [])
    for (const cell of this.cells) {
      if (cell !== CLEARED) {
        this.remainingCount += 1
        this.remainingByColor[cell] += 1
      }
    }
    this.rebuildExposure()
  }

  static fromGrid(grid: QuantizedGrid): PictureBoard {
    return new PictureBoard(grid.size, grid.cells)
  }

  clone(): PictureBoard {
    const copy = new PictureBoard(this.size, this.cells)
    copy.claimed.set(this.claimed)
    return copy
  }

  remainingCounts(paletteCount: number): number[] {
    return Array.from(this.remainingByColor.slice(0, paletteCount))
  }

  get(row: number, col: number): number {
    return this.cells[row * this.size + col]
  }

  isCleared(row: number, col: number): boolean {
    return this.get(row, col) === CLEARED
  }

  isExposed(row: number, col: number): boolean {
    return this.exposed[row * this.size + col] === 1
  }

  isClaimed(row: number, col: number): boolean {
    return this.claimed[row * this.size + col] === 1
  }

  exposedMask(): boolean[] {
    return Array.from(this.exposed, (value) => value === 1)
  }

  exposedCoords(color: number): GridCoord[] {
    return this.collectExposedCoords(color, false)
  }

  unclaimedExposedCoords(color: number): GridCoord[] {
    return this.collectExposedCoords(color, true)
  }

  private collectExposedCoords(color: number, unclaimedOnly: boolean): GridCoord[] {
    if (color < 0 || color >= this.exposedCellsByColor.length) return []
    const coords: GridCoord[] = []
    for (const i of this.exposedCellsByColor[color]) {
      if (this.exposed[i] === 1 && this.cells[i] === color && (!unclaimedOnly || this.claimed[i] === 0)) {
        coords.push({ row: Math.floor(i / this.size), col: i % this.size })
      }
    }
    coords.sort((a, b) => a.row - b.row || a.col - b.col)
    return coords
  }

  remainingCoords(color: number): GridCoord[] {
    const result: GridCoord[] = []
    for (let i = 0; i < this.cells.length; i += 1) {
      if (this.cells[i] === color) {
        result.push({ row: Math.floor(i / this.size), col: i % this.size })
      }
    }
    return result
  }

  hasExposed(color: number): boolean {
    return this.exposedCount(color) > 0
  }

  hasUnclaimedExposed(color: number): boolean {
    return this.unclaimedExposedCount(color) > 0
  }

  unclaimedExposedCount(color: number): number {
    if (color < 0 || color >= this.exposedCellsByColor.length) return 0
    let count = 0
    for (const i of this.exposedCellsByColor[color]) {
      if (this.exposed[i] === 1 && this.cells[i] === color && this.claimed[i] === 0) count += 1
    }
    return count
  }

  claim(coord: GridCoord): boolean {
    const i = coord.row * this.size + coord.col
    if (this.cells[i] === CLEARED || this.exposed[i] !== 1 || this.claimed[i] === 1) return false
    this.claimed[i] = 1
    return true
  }

  unclaim(coord: GridCoord): void {
    const i = coord.row * this.size + coord.col
    this.claimed[i] = 0
  }

  exposedCount(color: number): number {
    if (color < 0 || color >= this.exposedCountByColor.length) return 0
    return this.exposedCountByColor[color]
  }

  remainingCountOf(color: number): number {
    if (color < 0 || color >= this.remainingByColor.length) return 0
    return this.remainingByColor[color]
  }

  clear(coord: GridCoord): void {
    const i = coord.row * this.size + coord.col
    if (this.cells[i] === CLEARED) return
    const color = this.cells[i]
    this.setExposed(i, false)
    this.claimed[i] = 0
    this.cells[i] = CLEARED
    this.remainingCount -= 1
    if (color >= 0 && color < this.remainingByColor.length) {
      this.remainingByColor[color] -= 1
    }
    this.absorbClearedCell(coord.row, coord.col)
  }

  colorReachableCount(color: number): number {
    const visited = new Uint8Array(this.cells.length)
    const queue: number[] = []
    if (color >= 0 && color < this.exposedCellsByColor.length) {
      for (const i of this.exposedCellsByColor[color]) {
        if (this.exposed[i] === 1 && this.cells[i] === color) {
          visited[i] = 1
          queue.push(i)
        }
      }
    }
    let head = 0
    while (head < queue.length) {
      const i = queue[head]
      head += 1
      const row = Math.floor(i / this.size)
      const col = i % this.size
      this.visit(row - 1, col, color, visited, queue)
      this.visit(row + 1, col, color, visited, queue)
      this.visit(row, col - 1, color, visited, queue)
      this.visit(row, col + 1, color, visited, queue)
    }
    return queue.length
  }

  private visit(row: number, col: number, color: number, visited: Uint8Array, queue: number[]): void {
    if (row < 0 || col < 0 || row >= this.size || col >= this.size) return
    const i = row * this.size + col
    if (visited[i] === 0 && this.cells[i] === color) {
      visited[i] = 1
      queue.push(i)
    }
  }

  private rebuildExposure(): void {
    this.exposedCountByColor.fill(0)
    this.exposedCellsByColor = Array.from({ length: 256 }, () => [])
    this.exterior = floodExteriorAir(this.size, this.cells)
    const mask = computeExposedMask(this.size, this.cells)
    for (let i = 0; i < this.cells.length; i += 1) {
      this.exposed[i] = 0
      this.setExposed(i, mask[i] === 1)
    }
  }

  private absorbClearedCell(row: number, col: number): void {
    if (!this.touchesExteriorAir(row, col)) return
    const queue: number[] = []
    const start = row * this.size + col
    if (this.exterior[start] === 0) {
      this.exterior[start] = 1
      queue.push(start)
    }
    let head = 0
    while (head < queue.length) {
      const i = queue[head]
      head += 1
      const r = Math.floor(i / this.size)
      const c = i % this.size
      this.exposeNeighbor(r - 1, c)
      this.exposeNeighbor(r + 1, c)
      this.exposeNeighbor(r, c - 1)
      this.exposeNeighbor(r, c + 1)
      this.enqueueCleared(r - 1, c, queue)
      this.enqueueCleared(r + 1, c, queue)
      this.enqueueCleared(r, c - 1, queue)
      this.enqueueCleared(r, c + 1, queue)
    }
  }

  private touchesExteriorAir(row: number, col: number): boolean {
    if (isOnPictureEdge(row, col, this.size)) return true
    return (
      this.isExteriorAir(row - 1, col) ||
      this.isExteriorAir(row + 1, col) ||
      this.isExteriorAir(row, col - 1) ||
      this.isExteriorAir(row, col + 1)
    )
  }

  private isExteriorAir(row: number, col: number): boolean {
    if (!isPictureCoord(row, col, this.size)) return true
    return this.exterior[row * this.size + col] === 1
  }

  private enqueueCleared(row: number, col: number, queue: number[]): void {
    if (!isPictureCoord(row, col, this.size)) return
    const i = row * this.size + col
    if (this.exterior[i] === 1 || this.cells[i] !== CLEARED) return
    this.exterior[i] = 1
    queue.push(i)
  }

  private exposeNeighbor(row: number, col: number): void {
    if (!isPictureCoord(row, col, this.size)) return
    const i = row * this.size + col
    if (this.cells[i] === CLEARED) return
    this.setExposed(i, true)
  }

  private setExposed(i: number, value: boolean): void {
    const was = this.exposed[i] === 1
    if (was === value) return
    this.exposed[i] = value ? 1 : 0
    const color = this.cells[i]
    if (color < 0 || color >= this.exposedCountByColor.length) return
    if (value) {
      this.exposedCountByColor[color] += 1
      this.exposedCellsByColor[color].push(i)
    } else {
      this.exposedCountByColor[color] = Math.max(0, this.exposedCountByColor[color] - 1)
      const index = this.exposedCellsByColor[color].indexOf(i)
      if (index >= 0) this.exposedCellsByColor[color].splice(index, 1)
    }
  }
}
