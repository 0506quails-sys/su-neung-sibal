import type { Session, TimerView } from './timer.ts'

export interface ReflectionFields {
  learned: string
  difficult: string
  nextAction: string
}

export type ReflectionField = keyof ReflectionFields

export interface ReflectableSubject {
  id: string
  sessionId: string
  segmentId: string
  subject: string
  studyDate: string
  sessionStartAt: number
  sessionStartTime: string
  completedAt: number
}

export interface ReflectionRecord extends ReflectableSubject {
  fields: ReflectionFields
  createdAt: number
  updatedAt: number
}

export interface ArchiveEntry {
  subject: ReflectableSubject
  reflection: ReflectionRecord | null
}

export function emptyFields(): ReflectionFields {
  return { learned: '', difficult: '', nextAction: '' }
}

export function hasReflectionContent(fields: ReflectionFields): boolean {
  return Object.values(fields).some((content) => content.trim().length > 0)
}

export function completedSubjects(session: Session, view: TimerView): ReflectableSubject[] {
  return view.rows.slice(0, Math.max(0, view.index))
    .filter((row) => row.kind === 'study')
    .map((row) => ({
      id: `${session.id}/${row.id}`,
      sessionId: session.id,
      segmentId: row.id,
      subject: row.name,
      studyDate: session.studyDate,
      sessionStartAt: session.startAt,
      sessionStartTime: session.startTime,
      completedAt: row.endAt,
    }))
}
