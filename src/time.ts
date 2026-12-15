import { MINUTE } from './schedule.ts'

const pad = (value: number) => String(value).padStart(2, '0')

export function dateInputValue(now: number): string {
  const date = new Date(now)
  return [String(date.getFullYear()).padStart(4, '0'), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}

export function parseStartAt(date: string, time: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null

  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  if (year === 0 || hour > 23 || minute > 59) return null

  const result = new Date(0)
  result.setFullYear(year, month - 1, day)
  result.setHours(hour, minute, 0, 0)
  if (dateInputValue(result.getTime()) !== date || clockTime(result.getTime()) !== time) return null

  return result.getTime()
}

export function clockTime(timestamp: number, showSeconds = false): string {
  const date = new Date(timestamp)
  const parts = [pad(date.getHours()), pad(date.getMinutes())]
  if (showSeconds) parts.push(pad(date.getSeconds()))
  return parts.join(':')
}

function localDay(timestamp: number): number {
  const date = new Date(timestamp)
  const utc = new Date(0)
  utc.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate())
  return utc.getTime() / (24 * 60 * MINUTE)
}

export function scheduleTime(timestamp: number, startAt: number): string {
  const day = localDay(timestamp) - localDay(startAt)
  const clock = clockTime(timestamp, new Date(timestamp).getSeconds() !== 0)
  if (day === 0) return clock
  if (day < 0) return `${day === -1 ? '전날' : `${-day}일 전`} ${clock}`
  return `${day === 1 ? '다음 날' : `${day}일 후`} ${clock}`
}

export function countdown(ms: number, round = Math.ceil): string {
  const seconds = Math.max(0, round(ms / 1000))
  return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`
}

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `${rest}분`
  return rest ? `${hours}시간 ${rest}분` : `${hours}시간`
}
