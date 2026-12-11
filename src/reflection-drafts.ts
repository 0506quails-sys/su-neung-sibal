import type { ReflectableSubject, ReflectionFields } from './reflections.ts'

export interface ReflectionDraft {
  subject: ReflectableSubject
  fields: ReflectionFields
  createdAt: number
  updatedAt: number
}

const prefix = 'su-neung-sibal:reflection-draft:'

export function readDrafts(): Map<string, ReflectionDraft> {
  const drafts = new Map<string, ReflectionDraft>()
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (!key?.startsWith(prefix)) continue
      try {
        const draft: ReflectionDraft = JSON.parse(localStorage.getItem(key) ?? 'null')
        if (draft?.subject && key === prefix + draft.subject.id
          && ['sessionId', 'segmentId', 'subject', 'studyDate', 'sessionStartTime'].every((field) => (
            typeof draft.subject[field as keyof ReflectableSubject] === 'string'
          ))
          && Number.isFinite(draft.subject.sessionStartAt) && Number.isFinite(draft.subject.completedAt)
          && ['learned', 'difficult', 'nextAction'].every((field) => (
            typeof draft.fields?.[field as keyof ReflectionFields] === 'string'
          ))
          && Number.isFinite(draft.createdAt) && Number.isFinite(draft.updatedAt)) {
          drafts.set(draft.subject.id, draft)
        }
      } catch {
        // Other recoverable drafts can still be loaded.
      }
    }
  } catch {
    // IndexedDB can still be available when localStorage is blocked.
  }
  return drafts
}

export function stageDraft(draft: ReflectionDraft): boolean {
  try {
    localStorage.setItem(prefix + draft.subject.id, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

export function clearStagedDraft(draft: ReflectionDraft) {
  try {
    const key = prefix + draft.subject.id
    if (localStorage.getItem(key) === JSON.stringify(draft)) localStorage.removeItem(key)
  } catch {
    // A committed draft is filtered out during recovery if cleanup was blocked.
  }
}
