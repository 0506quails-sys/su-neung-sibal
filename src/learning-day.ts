import { dateInputValue } from './time.ts'

function localBoundary(now: number): Date {
  const boundary = new Date(now)
  boundary.setHours(2, 0, 0, 0)
  return boundary
}

export function learningDate(now: number): string {
  const boundary = localBoundary(now)
  if (now < boundary.getTime()) boundary.setDate(boundary.getDate() - 1)
  return dateInputValue(boundary.getTime())
}

export function nextLearningDayChange(now: number): number {
  const boundary = localBoundary(now)
  if (now >= boundary.getTime()) {
    boundary.setDate(boundary.getDate() + 1)
    boundary.setHours(2, 0, 0, 0)
  }
  return boundary.getTime()
}
