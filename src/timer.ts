import { getSegments, MINUTE } from './schedule.ts'
import type { Segment } from './schedule.ts'
import { clockTime, dateInputValue } from './time.ts'

export interface Session {
  id: string
  studyDate: string
  startTime: string
  startAt: number
  includeLanguage: boolean
  pauseMsBySegment: readonly number[]
  paused: { segmentIndex: number; startedAt: number } | null
}

export interface ScheduledSegment extends Segment {
  startAt: number
  endAt: number
}

export interface TimerView {
  phase: 'waiting' | 'running' | 'paused' | 'complete'
  rows: readonly ScheduledSegment[]
  index: number
  remainingMs: number
  progress: number
  pauseElapsedMs: number
  endAt: number
}

export function sessionIdentity(startAt: number, id: string): Pick<Session, 'id' | 'studyDate' | 'startTime'> {
  return {
    id,
    studyDate: dateInputValue(startAt),
    startTime: clockTime(startAt, new Date(startAt).getSeconds() !== 0),
  }
}

export function createSession(startAt: number, includeLanguage: boolean): Session {
  const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('')
  return {
    ...sessionIdentity(startAt, id),
    startAt,
    includeLanguage,
    pauseMsBySegment: getSegments(includeLanguage).map(() => 0),
    paused: null,
  }
}

export function buildSchedule(
  startAt: number,
  includeLanguage: boolean,
  pauseMsBySegment: readonly number[] = [],
): ScheduledSegment[] {
  let cursor = startAt
  return getSegments(includeLanguage).map((segment, index) => {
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
  const { startAt, includeLanguage, pauseMsBySegment, paused } = session
  const baseRows = buildSchedule(startAt, includeLanguage, pauseMsBySegment)
  const endAt = baseRows[baseRows.length - 1].endAt
  const common = { rows: baseRows, pauseElapsedMs: 0, endAt }

  if (paused) {
    const pauseElapsedMs = Math.max(0, now - paused.startedAt)
    const rows = buildSchedule(
      startAt,
      includeLanguage,
      addPause(session, paused.segmentIndex, pauseElapsedMs),
    )
    const row = baseRows[paused.segmentIndex]
    const remainingMs = Math.min(row.minutes * MINUTE, row.endAt - paused.startedAt)

    return {
      phase: 'paused',
      rows,
      index: paused.segmentIndex,
      remainingMs,
      progress: 1 - remainingMs / (row.minutes * MINUTE),
      pauseElapsedMs,
      endAt: rows[rows.length - 1].endAt,
    }
  }

  if (now < startAt) {
    return { ...common, phase: 'waiting', index: -1, remainingMs: startAt - now, progress: 0 }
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
