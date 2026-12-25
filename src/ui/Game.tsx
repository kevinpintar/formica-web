import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createClock,
  elapsedSeconds,
  freezeClock,
  pauseClock,
  resetClock,
  resumeClock,
  startClock,
  type GameplayClock,
} from '../core/clock'
import { generateLayout } from '../core/generator'
import {
  ANT_TRIP_DURATION_MS,
  ANT_TRIP_DURATION_JITTER_MS,
  LOOKAHEAD_STACKS,
  antPickupDelayMs,
  computeDispatchIntervalMs,
  computeMaxInFlight,
} from '../core/pacing'
import { buildDebugSnapshot, type DebugSnapshot } from '../core/debugSnapshot'
import { extraSlotRemaining, magnetRemaining, RulesEngine, shuffleRemaining } from '../core/rules'
import {
  TURBO_AUTO_PULL_INTERVAL_MS,
  TURBO_SPEED_MULTIPLIER,
  getTurboAutoPullChannel,
  isTurboActive,
  turboDispatchIntervalMs,
  turboMaxInFlight,
  turboScaleMs,
} from '../core/turbo'
import {
  formatMmss,
  hudScoreLabel,
  recordFailure,
  recordPlay,
  recordWin,
  scoreToBeat,
} from '../core/scoring'
import { seedFromString, randomSeed, seedToString } from '../core/rng'
import { colorBlindSymbol } from '../core/symbols'
import type { AntTrip, AppSettings, RunScoreOutcome, SavedPuzzle } from '../core/types'
import { cssRgb } from '../core/types'
import { haptic, playSound } from '../feedback'
import { BoardCanvas } from './BoardCanvas'
import { SettingsModal } from './SettingsModal'
import { SnapshotModal } from './SnapshotModal'
import { Stars } from './Stars'

interface GameProps {
  puzzle: SavedPuzzle
  settings: AppSettings
  reuseSeed?: string | null
  onBack: () => void
  onSettingsChange: (settings: AppSettings) => void
  onPuzzleChange: (puzzle: SavedPuzzle) => void
}

export function Game({ puzzle, settings, reuseSeed, onBack, onSettingsChange, onPuzzleChange }: GameProps) {
  const [engine, setEngine] = useState<RulesEngine | null>(null)
  const [layoutSeed, setLayoutSeed] = useState<string | null>(reuseSeed ?? null)
  const [preparing, setPreparing] = useState(true)
  const [clock, setClock] = useState<GameplayClock>(createClock())
  const [now, setNow] = useState(Date.now())
  const [trips, setTrips] = useState<AntTrip[]>([])
  const [revision, setRevision] = useState(0)
  const [showSettings, setShowSettings] = useState(false)
  const [snapshot, setSnapshot] = useState<DebugSnapshot | null>(null)
  const [outcome, setOutcome] = useState<RunScoreOutcome | null>(null)
  const [band, setBand] = useState('Medium')
  const recorded = useRef(false)
  const puzzleRef = useRef(puzzle)
  const engineRef = useRef<RulesEngine | null>(null)
  const antsBusy = useRef(false)
  const antsQueued = useRef(false)
  const [antsInFlight, setAntsInFlight] = useState(false)
  const [turboActive, setTurboActive] = useState(false)
  const [turboBanner, setTurboBanner] = useState(false)
  const turboRef = useRef(false)
  const turboAnnounced = useRef(false)
  const overlayOpenRef = useRef(false)
  const selectChannelRef = useRef<(channel: number) => void>(() => {})
  puzzleRef.current = puzzle

  const startRun = useCallback(
    (seed?: string | null) => {
      setPreparing(true)
      recorded.current = false
      turboAnnounced.current = false
      turboRef.current = false
      setTurboActive(false)
      setTurboBanner(false)
      setOutcome(null)
      setSnapshot(null)
      setTrips([])
      setClock(resetClock())
      window.setTimeout(() => {
        const current = puzzleRef.current
        const nextSeed = seed ? seedFromString(seed) : randomSeed()
        const generated = generateLayout(
          current.id,
          current.grid,
          current.palette,
          current.colorCounts,
          nextSeed,
        )
        const nextEngine = RulesEngine.fromLayout(
          current.grid,
          current.palette.length,
          generated.layout.channels,
          nextSeed,
        )
        const played = recordPlay(current.stats, seedToString(nextSeed))
        onPuzzleChange({ ...current, stats: played, modifiedAt: new Date().toISOString() })
        setLayoutSeed(seedToString(nextSeed))
        engineRef.current = nextEngine
        setEngine(nextEngine)
        setBand(generated.layout.difficulty.band)
        setRevision((value) => value + 1)
        setPreparing(false)
      }, 20)
    },
    [onPuzzleChange],
  )

  useEffect(() => {
    startRun(reuseSeed)
  }, [reuseSeed, startRun])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const onVis = () => {
      setClock((current) => (document.hidden ? pauseClock(current, Date.now()) : resumeClock(current, Date.now())))
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const overlayOpen = showSettings || snapshot !== null

  useEffect(() => {
    overlayOpenRef.current = overlayOpen
    setClock((current) => (overlayOpen ? pauseClock(current, Date.now()) : resumeClock(current, Date.now())))
  }, [overlayOpen])

  const elapsed =
    clock.isPaused || clock.isFrozen || overlayOpen
      ? clock.isPaused || clock.isFrozen
        ? clock.accumulated
        : elapsedSeconds(clock, now)
      : elapsedSeconds(clock, now)
  const remaining = engine?.state.board.remainingCount ?? puzzle.grid.cells.length
  const total = puzzle.grid.cells.length
  const score = scoreToBeat(puzzle.stats, total)

  const publishEngine = (next: RulesEngine) => {
    engineRef.current = next
    setEngine(new RulesEngine(next.state, true))
    setRevision((value) => value + 1)
  }

  const runAntWaves = async () => {
    if (antsBusy.current) {
      antsQueued.current = true
      return
    }
    antsBusy.current = true
    setAntsInFlight(true)
    try {
      while (engineRef.current) {
        const current = engineRef.current
        const flyingBySlot = current.state.slots.map((_, index) =>
          current.state.inFlight.filter((trip) => trip.slot === index).length,
        )
        const turbo = turboRef.current
        const limits = current.state.slots.map((slot, index) => {
          if (!slot || slot.remaining <= 0) return 0
          if (!current.state.board.hasUnclaimedExposed(slot.stack.colorIndex)) return 0
          const cap = turboMaxInFlight(computeMaxInFlight(slot.remaining + flyingBySlot[index]), turbo)
          return Math.max(0, cap - flyingBySlot[index])
        })
        const next = new RulesEngine(current.state, true)
        const events = next.collectAntBatch(limits, false)
        const dispatched = events.find((event) => event.type === 'antsDispatched')
        if (!dispatched || dispatched.type !== 'antsDispatched' || dispatched.trips.length === 0) {
          if (current.state.inFlight.length > 0) {
            await sleep(antPickupDelayMs(turboScaleMs(ANT_TRIP_DURATION_MS, turboRef.current)))
            const pickup = new RulesEngine(engineRef.current.state, true)
            const pickupEvents = pickup.completePickups()
            publishEngine(pickup)
            if (pickupEvents.some((event) => event.type === 'stackCleared')) {
              playSound('clear', settings)
              haptic('light', settings)
            }
            continue
          }
          const settled = new RulesEngine(current.state, true)
          const cleared = settled.clearFinishedSlots()
          publishEngine(settled)
          if (cleared.length > 0) {
            playSound('clear', settings)
            haptic('light', settings)
          }
          break
        }

        setTrips(dispatched.trips)
        publishEngine(next)

        const remainingDispatchable = next.state.slots
          .filter(
            (slot) =>
              slot !== null && slot.remaining > 0 && next.state.board.hasUnclaimedExposed(slot.stack.colorIndex),
          )
          .map((slot) => slot!.remaining)
        const paceRemaining =
          remainingDispatchable.length > 0
            ? Math.max(...remainingDispatchable)
            : Math.max(1, ...next.state.inFlight.map((trip) => trip.slot).map((slot) => next.state.slots[slot]?.remaining ?? 1))
        const interval = turboDispatchIntervalMs(
          computeDispatchIntervalMs(
            paceRemaining,
            Math.max(1, remainingDispatchable.length || next.state.inFlight.length),
          ),
          turboRef.current,
        )
        const pickupDelay = antPickupDelayMs(turboScaleMs(ANT_TRIP_DURATION_MS, turboRef.current))
        await sleep(pickupDelay)
        const afterPickup = new RulesEngine(engineRef.current.state, true)
        for (const trip of dispatched.trips) afterPickup.completePickup(trip.id)
        const pickupEvents = afterPickup.clearFinishedSlots()
        publishEngine(afterPickup)
        if (pickupEvents.length > 0) {
          playSound('clear', settings)
          haptic('light', settings)
        }
        await sleep(Math.max(0, interval - pickupDelay))
      }
      await sleep(
        turboScaleMs(ANT_TRIP_DURATION_MS + ANT_TRIP_DURATION_JITTER_MS, turboRef.current) -
          antPickupDelayMs(turboScaleMs(ANT_TRIP_DURATION_MS, turboRef.current)),
      )
    } finally {
      antsBusy.current = false
      setAntsInFlight(false)
      if (antsQueued.current) {
        antsQueued.current = false
        void runAntWaves()
        return
      }
      const current = engineRef.current
      if (current) {
        current.settleOutcome()
        publishEngine(current)
        if (current.outcome === 'won' || current.outcome === 'lost') {
          setClock((clockState) => freezeClock(clockState, Date.now()))
        }
      }
    }
  }

  const applyEvents = (next: RulesEngine, events: ReturnType<RulesEngine['apply']>) => {
    const dispatched = events.find((event) => event.type === 'antsDispatched')
    if (dispatched && dispatched.type === 'antsDispatched') setTrips(dispatched.trips)
    publishEngine(next)
    if (events.some((event) => event.type === 'stackCleared')) {
      playSound('clear', settings)
      haptic('light', settings)
    }
    if (next.outcome === 'won' || next.outcome === 'lost') {
      setClock((current) => freezeClock(current, Date.now()))
    }
  }

  useEffect(() => {
    if (!engine || preparing || recorded.current || antsInFlight) return
    if (engine.outcome === 'playing') return
    recorded.current = true
    const eaten = total - engine.state.board.remainingCount
    const time = elapsedSeconds(clock, Date.now())
    if (engine.outcome === 'won') {
      const result = recordWin(puzzleRef.current.stats, time, engine.state.moves, eaten, total)
      onPuzzleChange({ ...puzzleRef.current, stats: result.stats })
      setOutcome(result.outcome)
      playSound('win', settings)
      haptic('success', settings)
    } else {
      const result = recordFailure(puzzleRef.current.stats, eaten, total, time)
      onPuzzleChange({ ...puzzleRef.current, stats: result.stats })
      setOutcome(result.outcome)
      playSound('loss', settings)
      haptic('error', settings)
    }
  }, [antsInFlight, clock, engine, onPuzzleChange, preparing, revision, settings, total])

  const selectChannel = (channel: number) => {
    if (!engineRef.current || engineRef.current.outcome !== 'playing') return
    try {
      const next = new RulesEngine(engineRef.current.state, true)
      next.placeChannel(channel)
      setClock((current) => startClock(current, Date.now()))
      playSound('pick', settings)
      haptic('medium', settings)
      publishEngine(next)
      void runAntWaves()
    } catch {
      // Slot full or empty channel.
    }
  }
  useEffect(() => {
    selectChannelRef.current = selectChannel
  })

  useEffect(() => {
    if (!engine || preparing) {
      turboRef.current = false
      setTurboActive(false)
      return
    }
    const active = isTurboActive(engine.state.channels, engine.state.slots, engine.outcome)
    turboRef.current = active
    setTurboActive(active)
    if (active && !turboAnnounced.current) {
      turboAnnounced.current = true
      setTurboBanner(true)
      playSound('turbo', settings)
      haptic('success', settings)
      const hide = window.setTimeout(() => setTurboBanner(false), 1050)
      return () => window.clearTimeout(hide)
    }
    if (!active) {
      turboAnnounced.current = false
      setTurboBanner(false)
    }
  }, [engine, preparing, revision, settings])

  useEffect(() => {
    if (!turboActive || preparing) return
    const tryAutoPull = () => {
      if (overlayOpenRef.current || document.hidden) return
      const current = engineRef.current
      if (!current) return
      const channel = getTurboAutoPullChannel(current.state, current.outcome)
      if (channel !== null) selectChannelRef.current(channel)
    }
    tryAutoPull()
    const id = window.setInterval(tryAutoPull, TURBO_AUTO_PULL_INTERVAL_MS)
    return () => window.clearInterval(id)
  }, [turboActive, preparing, overlayOpen, revision])

  const activateBooster = (kind: 'extra' | 'shuffle' | 'magnet') => {
    if (!engineRef.current || engineRef.current.outcome !== 'playing') return
    const next = new RulesEngine(engineRef.current.state, true)
    try {
      if (kind === 'extra') applyEvents(next, next.apply({ type: 'extraSlot' }))
      if (kind === 'shuffle') applyEvents(next, next.apply({ type: 'shuffleChannels' }))
      if (kind === 'magnet') {
        const slot = next.mostBlockedSlot()
        if (slot >= 0) {
          applyEvents(next, next.apply({ type: 'magnetClear', target: { kind: 'stuckSlot', index: slot } }))
        } else {
          const remaining = next.state.board.remainingCounts(next.state.paletteCount)
          const color = remaining.findIndex((count) => count > 0)
          if (color < 0) return
          applyEvents(next, next.apply({ type: 'magnetClear', target: { kind: 'color', color } }))
        }
      }
      playSound('boost', settings)
      haptic('medium', settings)
      void runAntWaves()
    } catch {
      // Booster unavailable.
    }
  }

  const captureSnapshot = () => {
    if (!engineRef.current) return
    setSnapshot(
      buildDebugSnapshot({
        puzzle: puzzleRef.current,
        engine: engineRef.current,
        seed: layoutSeed,
        elapsedSeconds: elapsedSeconds(clock, Date.now()),
      }),
    )
  }

  if (preparing || !engine) {
    return (
      <div className="screen">
        <div className="topbar">
          <button className="icon-btn" type="button" onClick={onBack} aria-label="Back">
            ‹
          </button>
          <h1>{puzzle.title}</h1>
          <span />
        </div>
        <div className="preparing">Preparing picnic…</div>
      </div>
    )
  }

  const slots = engine.state.slots
  const channels = engine.state.channels

  return (
    <div className="screen game-screen">
      <div className="topbar">
        <button className="icon-btn" type="button" onClick={onBack} aria-label="Back">
          ‹
        </button>
        <h1>{puzzle.title}</h1>
        <div className="topbar-actions">
          <button className="icon-btn sand" type="button" onClick={captureSnapshot} aria-label="Snapshot game state">
            ⎘
          </button>
          <button className="icon-btn sand" type="button" onClick={() => setShowSettings(true)} aria-label="Settings">
            ⚙
          </button>
          <button
            className="icon-btn sand"
            type="button"
            onClick={() => startRun(null)}
            aria-label="Replay with new layout"
          >
            ⇄
          </button>
        </div>
      </div>
      <div className="hud">
        <div className="hud-lead">
          <span className={`badge ${band.split('–')[0].toLowerCase()}`}>{band}</span>
          {turboActive && (
            <span className="turbo-pill" aria-label="Turbo mode">
              Turbo!
            </span>
          )}
        </div>
        <div className="timer" aria-label={`Elapsed time ${formatMmss(elapsed)}`}>
          <span aria-hidden="true">⏱</span>
          <span>{formatMmss(elapsed)}</span>
        </div>
        <div className="hud-score">
          <span className="score-line">{hudScoreLabel(score)}</span>
          <span className="left-count">{remaining.toLocaleString('en-US')} left</span>
        </div>
      </div>
      <div className="game-stage">
        {turboBanner && (
          <div className="turbo-banner" aria-live="polite">
            Turbo!
          </div>
        )}
        <BoardCanvas
          board={engine.state.board}
          palette={puzzle.palette}
          trips={trips}
          colorBlind={settings.colorBlindSymbols}
          revision={revision}
          speedMultiplier={turboActive ? TURBO_SPEED_MULTIPLIER : 1}
        />
        <div className={`slots ${slots.length === 6 ? 'six' : ''}`}>
          {slots.map((slot, index) => (
            <div className="slot" key={`slot-${index}`}>
              {slot && (
                <div
                  className={`stack ${engine.state.board.hasUnclaimedExposed(slot.stack.colorIndex) || engine.state.inFlight.some((trip) => trip.slot === index) ? '' : 'blocked'}`}
                  style={{ background: cssRgb(puzzle.palette[slot.stack.colorIndex].srgb), width: '100%', height: '100%' }}
                >
                  <span>🐜</span>
                  {settings.colorBlindSymbols && <span>{colorBlindSymbol(slot.stack.colorIndex)}</span>}
                  <span className="count">{slot.remaining}</span>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="channels">
          {channels.map((channel, channelIndex) => (
            <div className="channel" key={`channel-${channelIndex}`}>
              <div className="channel-lane">
                {channel.slice(0, LOOKAHEAD_STACKS).map((stack, stackIndex) => (
                  <button
                    key={stack.id}
                    type="button"
                    className={`stack ${stackIndex === 0 ? 'front' : 'queued'}`}
                    style={{ background: cssRgb(puzzle.palette[stack.colorIndex].srgb) }}
                    disabled={stackIndex !== 0 || engine.outcome !== 'playing' || !engine.state.slots.some((slot) => slot === null)}
                    onClick={() => selectChannel(channelIndex)}
                  >
                    <span className="ant-icon" aria-hidden="true">
                      🐜
                    </span>
                    {settings.colorBlindSymbols && <span>{colorBlindSymbol(stack.colorIndex)}</span>}
                    <span className="count">{stack.count}</span>
                  </button>
                ))}
              </div>
              {channel.length > 0 && <span className="lane-count">{channel.length}</span>}
            </div>
          ))}
        </div>
        <div className="boosters">
          <button
            className="booster"
            type="button"
            disabled={extraSlotRemaining(engine.state.boosters) === 0 || engine.outcome !== 'playing'}
            onClick={() => activateBooster('extra')}
          >
            <span className="uses">{extraSlotRemaining(engine.state.boosters)}</span>
            <span className="booster-icon" aria-hidden="true">
              ▣
            </span>
            Extra Slot
          </button>
          <button
            className="booster"
            type="button"
            disabled={shuffleRemaining(engine.state.boosters) === 0 || engine.outcome !== 'playing'}
            onClick={() => activateBooster('shuffle')}
          >
            <span className="uses">{shuffleRemaining(engine.state.boosters)}</span>
            <span className="booster-icon" aria-hidden="true">
              ⇄
            </span>
            Shuffle
          </button>
          <button
            className="booster"
            type="button"
            disabled={magnetRemaining(engine.state.boosters) === 0 || engine.outcome !== 'playing'}
            onClick={() => activateBooster('magnet')}
          >
            <span className="uses">{magnetRemaining(engine.state.boosters)}</span>
            <span className="booster-icon" aria-hidden="true">
              ∪
            </span>
            Magnet
          </button>
        </div>
      </div>
      {snapshot && <SnapshotModal snapshot={snapshot} onClose={() => setSnapshot(null)} />}
      {showSettings && (
        <SettingsModal
          settings={settings}
          onChange={onSettingsChange}
          onClose={() => setShowSettings(false)}
          onReplay={() => {
            setShowSettings(false)
            startRun(null)
          }}
          onRestart={() => {
            setShowSettings(false)
            startRun(layoutSeed)
          }}
        />
      )}
      {outcome && engine.outcome !== 'playing' && (
        <div className="modal-backdrop">
          <div className="modal">
            <h2>{engine.outcome === 'won' ? 'Picture cleared!' : 'Picnic paused'}</h2>
            {outcome.isNewRecord && (
              <div className="record-pill">{engine.outcome === 'won' ? 'New Record!' : 'New Best!'}</div>
            )}
            <p className="help">
              {engine.outcome === 'won'
                ? outcome.isFirstClear
                  ? `Cleared in ${formatMmss(outcome.elapsedSeconds)}. Completion time is now the score to beat.`
                  : `This run ${formatMmss(outcome.elapsedSeconds)} · Best ${formatMmss(outcome.bestTimeSeconds ?? outcome.elapsedSeconds)}`
                : `${outcome.pixelsEaten.toLocaleString('en-US')} / ${outcome.totalPixels.toLocaleString('en-US')} px eaten`}
            </p>
            <Stars
              rating={puzzle.userRating}
              onChange={(rating) => onPuzzleChange({ ...puzzle, userRating: rating })}
            />
            <div className="overlay-actions">
              <button className="primary" type="button" onClick={() => startRun(null)}>
                Replay (New Layout)
              </button>
              <button className="secondary" type="button" onClick={() => startRun(layoutSeed)}>
                Restart
              </button>
              <button className="secondary" type="button" onClick={onBack}>
                Back to Library
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}
