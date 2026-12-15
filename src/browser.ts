import { useCallback, useEffect, useRef, useState } from 'react'
import { decodeData, defaultData, reconcileLearningDate, STORAGE_KEY } from './storage.ts'
import type { AppData } from './storage.ts'
import { koreanPrepStartAt, stopWarmup } from './timer.ts'
import type { Session, TimerView } from './timer.ts'

export function useClock() {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const interval = window.setInterval(refresh, 250)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [])

  return [now, setNow] as const
}

function loadApp() {
  const now = Date.now()
  try {
    return { data: decodeData(window.localStorage.getItem(STORAGE_KEY), now), available: true }
  } catch {
    return { data: defaultData(now), available: false }
  }
}

function reconcileAppData(data: AppData, now: number): AppData {
  const current = reconcileLearningDate(data, now)
  const { session } = current
  if (session?.warmupStartedAt === undefined || now < koreanPrepStartAt(session.startAt)) return current
  return { ...current, session: stopWarmup(session) }
}

export function useAppData(now: number) {
  const [initial] = useState(loadApp)
  const [data, setData] = useState(initial.data)
  const [storageAvailable, setStorageAvailable] = useState(initial.available)
  const latest = useRef(data)

  const persist = useCallback((value: AppData) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
      setStorageAvailable(true)
      return true
    } catch {
      setStorageAvailable(false)
      return false
    }
  }, [])

  const save = useCallback(() => persist(reconcileAppData(latest.current, Date.now())), [persist])

  useEffect(() => {
    if (initial.available) persist(latest.current)
  }, [initial, persist])

  const replace = useCallback((next: AppData) => {
    if (next === latest.current) return
    latest.current = next
    setData(next)
    persist(next)
  }, [persist])

  useEffect(() => {
    replace(reconcileAppData(latest.current, now))
  }, [now, replace])

  const change = (update: (previous: AppData) => AppData) => {
    const interactionTime = Date.now()
    const previous = reconcileAppData(latest.current, interactionTime)
    replace(reconcileAppData(update(previous), interactionTime))
  }

  return { data, change, save, storageAvailable }
}

export function useChime(enabled: boolean) {
  const context = useRef<AudioContext | null>(null)

  const unlock = useCallback(() => {
    try {
      if (!context.current) context.current = new AudioContext()
      if (context.current.state !== 'running') void context.current.resume().catch(() => {})
    } catch {
      // Audio can be unavailable or blocked by the browser.
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [enabled, unlock])

  useEffect(() => () => {
    if (context.current) void context.current.close().catch(() => {})
    context.current = null
  }, [])

  const play = useCallback(() => {
    const audio = context.current
    if (audio?.state !== 'running') return

    const now = audio.currentTime
    for (const [offset, frequency] of [[0, 523.25], [0.14, 659.25]]) {
      const oscillator = audio.createOscillator()
      const volume = audio.createGain()
      const start = now + offset
      oscillator.frequency.value = frequency
      volume.gain.setValueAtTime(0, start)
      volume.gain.linearRampToValueAtTime(0.12, start + 0.025)
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.22)
      oscillator.connect(volume)
      volume.connect(audio.destination)
      oscillator.start(start)
      oscillator.stop(start + 0.23)
    }
  }, [])

  return { unlock, play }
}

export function useTransition(
  session: Session | null,
  view: TimerView | null,
  now: number,
  sound: boolean,
  play: () => void,
) {
  const previous = useRef<{ startAt: number; index: number; observedAt: number } | null>(null)
  const [notice, setNotice] = useState<{ startAt: number; index: number; at: number } | null>(null)

  useEffect(() => {
    if (!session || !view) {
      previous.current = null
      return
    }

    const last = previous.current
    previous.current = { startAt: session.startAt, index: view.index, observedAt: now }
    if (!last || last.startAt !== session.startAt || last.index === view.index || view.phase === 'paused') return

    setNotice({ startAt: session.startAt, index: view.index, at: now })

    const boundary = view.rows[view.index]?.startAt ?? view.endAt
    // A restored or skipped boundary does not produce delayed audio.
    if (sound
      && document.visibilityState === 'visible'
      && view.index === last.index + 1
      && now - boundary <= 2_000
      && now - last.observedAt <= 2_000) play()
  }, [session, view, now, sound, play])

  return !!notice
    && session?.startAt === notice.startAt
    && view?.index === notice.index
    && (view.phase === 'running' || view.phase === 'complete')
    && now - notice.at < 5_000
}

export function useWakeLock(enabled: boolean) {
  const supported = window.isSecureContext && 'wakeLock' in navigator
  const [active, setActive] = useState(false)

  useEffect(() => {
    if (!enabled || !supported) return
    let cancelled = false
    let pending = false
    let lock: WakeLockSentinel | null = null

    async function request() {
      if (cancelled || pending || (lock && !lock.released) || document.visibilityState !== 'visible') return

      pending = true
      try {
        const acquired = await navigator.wakeLock.request('screen')
        if (cancelled || document.visibilityState !== 'visible') {
          await acquired.release()
          return
        }
        lock = acquired
        setActive(!acquired.released)
        acquired.addEventListener('release', () => {
          if (!cancelled) setActive(false)
        }, { once: true })
      } catch {
        if (!cancelled) setActive(false)
      } finally {
        pending = false
      }
    }

    void request()
    document.addEventListener('visibilitychange', request)
    window.addEventListener('focus', request)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', request)
      window.removeEventListener('focus', request)
      if (lock) void lock.release().catch(() => {})
      setActive(false)
    }
  }, [enabled, supported])

  return { supported, active: enabled && active }
}
