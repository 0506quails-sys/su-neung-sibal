import { learningDate, nextLearningDayChange } from './learning-day.ts'
import { getSegments } from './schedule.ts'
import { buildSchedule, sessionIdentity } from './timer.ts'
import type { Session } from './timer.ts'

export const STORAGE_KEY = 'su-neung-sibal'
const VERSION = 1

export interface Settings {
  date: string
  time: string
  includeLanguage: boolean
  sound: boolean
  keepAwake: boolean
}

export interface AppData {
  version: typeof VERSION
  settings: Settings
  session: Session | null
  manualDateUntil: number | null
}

export function defaultData(now: number): AppData {
  return {
    version: VERSION,
    settings: {
      date: learningDate(now),
      time: '08:40',
      includeLanguage: false,
      sound: false,
      keepAwake: false,
    },
    session: null,
    manualDateUntil: null,
  }
}

export function reconcileLearningDate(data: AppData, now: number): AppData {
  if (data.manualDateUntil !== null && now < data.manualDateUntil) return data
  const date = learningDate(now)
  if (data.manualDateUntil === null && data.settings.date === date) return data
  return { ...data, settings: { ...data.settings, date }, manualDateUntil: null }
}

export function applySettingsPatch(data: AppData, patch: Partial<Settings>, now: number): AppData {
  return {
    ...data,
    settings: { ...data.settings, ...patch },
    manualDateUntil: typeof patch.date === 'string' ? nextLearningDayChange(now) : data.manualDateUntil,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && Math.abs(value) <= 8.64e15
}

function isPauseDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function readSession(value: unknown): Session | null {
  if (!isRecord(value)) return null
  const { startAt, includeLanguage, pauseMsBySegment, paused } = value
  if (!isTimestamp(startAt)
    || typeof includeLanguage !== 'boolean'
    || !Array.isArray(pauseMsBySegment)
    || pauseMsBySegment.length !== getSegments(includeLanguage).length
    || !pauseMsBySegment.every(isPauseDuration)) return null

  const rows = buildSchedule(startAt, includeLanguage, pauseMsBySegment)
  if (!isTimestamp(rows[rows.length - 1].endAt)) return null

  const { id, studyDate, startTime } = value
  const metadata = typeof id === 'string' && /^[\w:-]+$/.test(id)
    && typeof studyDate === 'string' && /^\d{4,6}-\d{2}-\d{2}$/.test(studyDate)
    && typeof startTime === 'string' && /^\d{2}:\d{2}(:\d{2})?$/.test(startTime)
    ? { id, studyDate, startTime }
    : sessionIdentity(startAt, `legacy:${startAt}`)
  const session = { ...metadata, startAt, includeLanguage, pauseMsBySegment }
  if (paused === null) return { ...session, paused: null }

  if (!isRecord(paused)) return null
  const { segmentIndex, startedAt } = paused
  if (typeof segmentIndex !== 'number' || !Number.isInteger(segmentIndex) || !isTimestamp(startedAt)) return null

  const row = rows[segmentIndex]
  if (!row || startedAt < row.startAt || startedAt >= row.endAt) return null

  return { ...session, paused: { segmentIndex, startedAt } }
}

export function decodeData(raw: string | null, now: number): AppData {
  const defaults = defaultData(now)
  if (raw === null) return defaults

  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value) || value.version !== VERSION) return defaults

    const { settings } = defaults
    let manualDateUntil = null
    if (isRecord(value.settings)) {
      const saved = value.settings
      if (isTimestamp(value.manualDateUntil)
        && now < value.manualDateUntil
        && typeof saved.date === 'string'
        && /^(?:\d{4}-\d{2}-\d{2})?$/.test(saved.date)) {
        settings.date = saved.date
        manualDateUntil = value.manualDateUntil
      }
      if (typeof saved.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$|^$/.test(saved.time)) settings.time = saved.time
      if (typeof saved.includeLanguage === 'boolean') settings.includeLanguage = saved.includeLanguage
      if (typeof saved.sound === 'boolean') settings.sound = saved.sound
      if (typeof saved.keepAwake === 'boolean') settings.keepAwake = saved.keepAwake
    }

    // Existing saves without an override deadline use the automatic date.
    return { ...defaults, session: readSession(value.session), manualDateUntil }
  } catch {
    return defaults
  }
}
