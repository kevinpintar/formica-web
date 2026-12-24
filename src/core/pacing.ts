export const ANT_TRIP_DURATION_MS = 1180
export const ANT_TRIP_DURATION_JITTER_MS = 220
export const ANT_PICKUP_FRACTION = 0.48
export const LOOKAHEAD_STACKS = 8

export function computeDispatchIntervalMs(remaining: number, activeSlotCount: number): number {
  const left = Math.max(1, Math.floor(remaining))
  const crowd = Math.max(0, Math.floor(activeSlotCount) - 1)
  let base: number
  if (left <= 15) {
    const t = (left - 1) / 14
    base = lerp(340, 260, t)
  } else if (left <= 30) {
    const t = (left - 16) / 14
    base = lerp(240, 170, t)
  } else {
    const t = Math.min(1, Math.sqrt((left - 31) / 45))
    base = lerp(150, 95, t)
  }
  const slowed = base + crowd * 6
  if (left <= 15) return clamp(Math.round(slowed), 260, 340)
  if (left <= 30) return clamp(Math.round(slowed), 170, 240)
  return clamp(Math.round(slowed), 95, 150)
}

export function computeMaxInFlight(remaining: number): number {
  const left = Math.max(1, Math.floor(remaining))
  if (left <= 15) return left <= 6 ? 2 : 3
  if (left <= 30) return 6
  if (left <= 48) return 8
  return 10
}

export function antTripDurationMs(random = Math.random): number {
  return ANT_TRIP_DURATION_MS + random() * ANT_TRIP_DURATION_JITTER_MS
}

export function antPickupDelayMs(durationMs = ANT_TRIP_DURATION_MS): number {
  return Math.round(durationMs * ANT_PICKUP_FRACTION)
}

function lerp(a: number, b: number, t: number): number {
  const u = Math.min(1, Math.max(0, t))
  return a + (b - a) * u
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
