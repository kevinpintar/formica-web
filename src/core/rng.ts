const MASK = 0xffffffffffffffffn

export class SeededGenerator {
  state: bigint

  constructor(seed: bigint) {
    this.state = seed === 0n ? 0x9e3779b97f4a7c15n : seed & MASK
  }

  next(): bigint {
    this.state = (this.state + 0x9e3779b97f4a7c15n) & MASK
    let z = this.state
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK
    return (z ^ (z >> 31n)) & MASK
  }

  nextInt(upperBound: number): number {
    if (upperBound <= 0) throw new Error('upperBound must be positive')
    return Number(this.next() % BigInt(upperBound))
  }

  nextDouble(): number {
    return Number(this.next() >> 11n) / Number(1n << 53n)
  }

  shuffle<T>(array: T[]): void {
    for (let i = array.length - 1; i >= 1; i -= 1) {
      const j = this.nextInt(i + 1)
      const tmp = array[i]
      array[i] = array[j]
      array[j] = tmp
    }
  }
}

export function fnv1a64(bytes: ArrayLike<number>): bigint {
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i] & 0xff)
    hash = (hash * 0x100000001b3n) & MASK
  }
  return hash
}

export function mixHash(...values: Array<bigint | number>): bigint {
  let hash = 0xcbf29ce484222325n
  for (const value of values) {
    let v = typeof value === 'bigint' ? value & MASK : BigInt(value) & MASK
    for (let i = 0; i < 8; i += 1) {
      hash ^= v & 0xffn
      hash = (hash * 0x100000001b3n) & MASK
      v >>= 8n
    }
  }
  return hash
}

export function seedFromString(value: string): bigint {
  return BigInt(value)
}

export function seedToString(seed: bigint): string {
  return seed.toString()
}

export function randomSeed(): bigint {
  const bytes = new Uint8Array(8)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 8; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  let seed = 0n
  for (const byte of bytes) {
    seed = (seed << 8n) | BigInt(byte)
  }
  return seed === 0n ? 1n : seed
}
