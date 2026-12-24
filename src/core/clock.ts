export interface GameplayClock {
  accumulated: number
  runningSince: number | null
  hasStarted: boolean
  isPaused: boolean
  isFrozen: boolean
}

export function createClock(): GameplayClock {
  return {
    accumulated: 0,
    runningSince: null,
    hasStarted: false,
    isPaused: false,
    isFrozen: false,
  }
}

export function startClock(clock: GameplayClock, now: number): GameplayClock {
  if (clock.isFrozen) return clock
  return {
    ...clock,
    hasStarted: true,
    isPaused: false,
    runningSince: clock.runningSince ?? now,
  }
}

export function pauseClock(clock: GameplayClock, now: number): GameplayClock {
  if (!clock.hasStarted || clock.isFrozen) return clock
  const accumulated =
    clock.runningSince === null ? clock.accumulated : clock.accumulated + Math.max(0, (now - clock.runningSince) / 1000)
  return { ...clock, accumulated, runningSince: null, isPaused: true }
}

export function resumeClock(clock: GameplayClock, now: number): GameplayClock {
  if (!clock.hasStarted || clock.isFrozen || !clock.isPaused) return clock
  return { ...clock, isPaused: false, runningSince: now }
}

export function freezeClock(clock: GameplayClock, now: number): GameplayClock {
  const accumulated =
    clock.runningSince === null ? clock.accumulated : clock.accumulated + Math.max(0, (now - clock.runningSince) / 1000)
  return { ...clock, accumulated, runningSince: null, isFrozen: true, isPaused: true }
}

export function resetClock(): GameplayClock {
  return createClock()
}

export function elapsedSeconds(clock: GameplayClock, now: number): number {
  if (clock.runningSince !== null) {
    return clock.accumulated + Math.max(0, (now - clock.runningSince) / 1000)
  }
  return clock.accumulated
}
