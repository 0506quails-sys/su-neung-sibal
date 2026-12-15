import { getSegments, KOREAN_PREP, MINUTE } from './schedule.ts'
import type { Segment } from './schedule.ts'
import { clockTime, dateInputValue } from './time.ts'

export interface Session {
  id: string
  studyDate: string
  startTime: string
  startAt: number
  includeLanguage: boolean
  skipKoreanPrep: boolean
  pauseMsBySegment: readonly number[]
  paused: { segmentIndex: number; startedAt: number } | null
  warmupStartedAt?: number
}

export interface ScheduledSegment extends Segment {
  startAt: number
  endAt: number
}

export interface TimerView {
  phase: 'waiting' | 'warmup' | 'running' | 'paused' | 'complete'
  rows: readonly ScheduledSegment[]
  index: number
  remainingMs: number
  progress: number
  pauseElapsedMs: number
  warmupElapsedMs: number
  endAt: number
}

export function sessionIdentity(startAt: number, id: string): Pick<Session, 'id' | 'studyDate' | 'startTime'> {
  return {
    id,
    studyDate: dateInputValue(startAt),
    startTime: clockTime(startAt, new Date(startAt).getSeconds() !== 0),
  }
}

export function koreanPrepStartAt(startAt: number): number {
  return startAt - KOREAN_PREP.minutes * MINUTE
}

export function createSession(startAt: number, includeLanguage: boolean, skipKoreanPrep = false): Session {
  const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('')
  return {
    ...sessionIdentity(startAt, id),
    startAt,
    includeLanguage,
    skipKoreanPrep,
    pauseMsBySegment: getSegments(includeLanguage, skipKoreanPrep).map(() => 0),
    paused: null,
  }
}

export function buildSchedule(
  startAt: number,
  includeLanguage: boolean,
  pauseMsBySegment: readonly number[] = [],
  skipKoreanPrep = false,
): ScheduledSegment[] {
  let cursor = skipKoreanPrep ? startAt : koreanPrepStartAt(startAt)
  return getSegments(includeLanguage, skipKoreanPrep).map((segment, index) => {
    const endAt = cursor + segment.minutes * MINUTE + (pauseMsBySegment[index] ?? 0)
    const row = { ...segment, startAt: cursor, endAt }
    cursor = endAt
    return row
  })
}

function addPause(session: Session, segmentIndex: number, durationMs: number) {
  return session.pauseMsBySegment.map((ms, index) => (
    index === segmentIndex ? ms + durationMs : ms
  ))
}

export function getTimerView(session: Session, now: number): TimerView {
  const { startAt, includeLanguage, skipKoreanPrep, pauseMsBySegment, paused, warmupStartedAt } = session
  const baseRows = buildSchedule(startAt, includeLanguage, pauseMsBySegment, skipKoreanPrep)
  const firstStartAt = baseRows[0].startAt
  const endAt = baseRows[baseRows.length - 1].endAt
  const common = { rows: baseRows, pauseElapsedMs: 0, warmupElapsedMs: 0, endAt }

  if (paused) {
    const pauseElapsedMs = Math.max(0, now - paused.startedAt)
    const rows = buildSchedule(
      startAt,
      includeLanguage,
      addPause(session, paused.segmentIndex, pauseElapsedMs),
      skipKoreanPrep,
    )
    const row = baseRows[paused.segmentIndex]
    const remainingMs = Math.min(row.minutes * MINUTE, row.endAt - paused.startedAt)

    return {
      ...common,
      phase: 'paused',
      rows,
      index: paused.segmentIndex,
      remainingMs,
      progress: 1 - remainingMs / (row.minutes * MINUTE),
      pauseElapsedMs,
      endAt: rows[rows.length - 1].endAt,
    }
  }

  if (now < firstStartAt) {
    const remainingMs = firstStartAt - now
    if (!skipKoreanPrep && warmupStartedAt !== undefined && warmupStartedAt < firstStartAt) {
      const warmupElapsedMs = Math.max(0, now - warmupStartedAt)
      return {
        ...common,
        phase: 'warmup',
        index: -1,
        remainingMs,
        warmupElapsedMs,
        progress: warmupElapsedMs / (firstStartAt - warmupStartedAt),
      }
    }
    return { ...common, phase: 'waiting', index: -1, remainingMs, progress: 0 }
  }

  const index = baseRows.findIndex(({ endAt: boundary }) => now < boundary)
  if (index === -1) {
    return { ...common, phase: 'complete', index: baseRows.length, remainingMs: 0, progress: 1 }
  }

  const row = baseRows[index]
  const remainingMs = Math.min(row.minutes * MINUTE, row.endAt - now)
  return {
    ...common,
    phase: 'running',
    index,
    remainingMs,
    progress: 1 - remainingMs / (row.minutes * MINUTE),
  }
}

export function startWarmup(session: Session, now: number): Session {
  if (session.skipKoreanPrep || session.paused || session.warmupStartedAt !== undefined
    || now >= koreanPrepStartAt(session.startAt)) return session
  return { ...session, warmupStartedAt: now }
}

export function stopWarmup(session: Session): Session {
  if (session.warmupStartedAt === undefined) return session
  const { warmupStartedAt, ...scheduled } = session
  return scheduled
}

export function pauseSession(session: Session, now: number): Session {
  const view = getTimerView(session, now)
  if (view.phase !== 'running') return session

  return { ...session, paused: { segmentIndex: view.index, startedAt: now } }
}

export function resumeSession(session: Session, now: number): Session {
  if (!session.paused) return session

  const { segmentIndex, startedAt } = session.paused
  return {
    ...session,
    pauseMsBySegment: addPause(session, segmentIndex, Math.max(0, now - startedAt)),
    paused: null,
  }
}
