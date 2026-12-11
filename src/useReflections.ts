import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clearStagedDraft, readDrafts, stageDraft } from './reflection-drafts.ts'
import { deleteReflection, readArchive, saveCompletions, saveReflection } from './reflection-db.ts'
import { emptyFields, hasReflectionContent } from './reflections.ts'
import type { ArchiveEntry, ReflectableSubject, ReflectionField, ReflectionFields } from './reflections.ts'

export type ReflectionSaveStatus = 'loading' | 'idle' | 'saving' | 'saved' | 'failed'

function sameFields(left: ReflectionFields, right: ReflectionFields) {
  return left.learned === right.learned && left.difficult === right.difficult && left.nextAction === right.nextAction
}

export function useReflections() {
  const [initialDrafts] = useState(readDrafts)
  const drafts = useRef(initialDrafts)
  const [draftView, setDraftView] = useState(() => new Map(initialDrafts))
  const failures = useRef(new Set<string>())
  const [entryView, setEntryView] = useState(new Map<string, ArchiveEntry>())
  const entries = useRef(entryView)
  const [loading, setLoading] = useState(true)
  const [archiveError, setArchiveError] = useState(false)
  const timers = useRef(new Map<string, number>())
  const writes = useRef(new Map<string, Promise<boolean>>())
  const pendingCompletions = useRef(new Map<string, ReflectableSubject>())
  const deleting = useRef(new Set<string>())

  const publishEntries = useCallback((next: Map<string, ArchiveEntry>) => {
    entries.current = next
    setEntryView(next)
  }, [])

  const refreshDraftView = useCallback(() => setDraftView(new Map(drafts.current)), [])

  const clearTimer = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id))
    timers.current.delete(id)
  }, [])

  const flush = useCallback((id: string): Promise<boolean> => {
    clearTimer(id)
    const existing = writes.current.get(id)
    if (existing) return existing
    if (deleting.current.has(id)) return Promise.resolve(false)

    const write = async () => {
      let draft = drafts.current.get(id)
      while (draft && !deleting.current.has(id)) {
        failures.current.delete(id)
        refreshDraftView()
        try {
          const entry = entries.current.get(id)
          if (hasReflectionContent(draft.fields) || entry?.reflection) {
            const reflection = await saveReflection(draft.subject, draft.fields, draft.updatedAt, draft.createdAt)
            publishEntries(new Map(entries.current).set(id, { subject: entry?.subject ?? draft.subject, reflection }))
          }
          if (drafts.current.get(id) === draft) {
            drafts.current.delete(id)
            clearTimer(id)
            clearStagedDraft(draft)
          }
        } catch {
          if (drafts.current.get(id) === draft) {
            failures.current.add(id)
            refreshDraftView()
            return false
          }
        }
        draft = drafts.current.get(id)
      }
      refreshDraftView()
      return !draft
    }

    const task = write().finally(() => { writes.current.delete(id) })
    writes.current.set(id, task)
    return task
  }, [clearTimer, publishEntries, refreshDraftView])

  const loadArchive = useCallback(async () => {
    setLoading(true)
    const previous = entries.current
    try {
      const loaded = await readArchive()
      const merged = new Map(loaded.map((entry) => [entry.subject.id, entry]))
      for (const [id, current] of entries.current) {
        const before = previous.get(id)
        if (!merged.has(id) || (before !== current && (before?.reflection || current.reflection))) {
          merged.set(id, current)
        }
      }
      publishEntries(merged)
      return true
    } catch {
      setArchiveError(true)
      return false
    } finally {
      setLoading(false)
    }
  }, [publishEntries])

  useEffect(() => {
    let active = true
    void loadArchive().then(() => {
      if (!active) return
      for (const [id, draft] of drafts.current) {
        const saved = entries.current.get(id)?.reflection
        if (saved && (saved.updatedAt > draft.updatedAt
          || (saved.updatedAt === draft.updatedAt && sameFields(saved.fields, draft.fields)))) {
          drafts.current.delete(id)
          clearStagedDraft(draft)
        } else {
          void flush(id)
        }
      }
      refreshDraftView()
    })

    const savePending = () => {
      for (const id of drafts.current.keys()) void flush(id)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') savePending()
    }
    window.addEventListener('pagehide', savePending)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      active = false
      window.removeEventListener('pagehide', savePending)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [flush, loadArchive, refreshDraftView])

  const recordCompleted = useCallback(async (subjects: readonly ReflectableSubject[], ensure = false) => {
    const added = subjects.filter(({ id }) => !entries.current.has(id))
    if (added.length) {
      const next = new Map(entries.current)
      for (const subject of added) {
        next.set(subject.id, { subject, reflection: null })
        pendingCompletions.current.set(subject.id, subject)
      }
      publishEntries(next)
    }
    const batch = ensure ? subjects : added
    if (!batch.length) return

    try {
      await saveCompletions(batch)
      for (const subject of batch) pendingCompletions.current.delete(subject.id)
    } catch {
      setArchiveError(true)
    }
  }, [publishEntries])

  function edit(subject: ReflectableSubject, field: ReflectionField, value: string) {
    if (deleting.current.has(subject.id)) return
    const id = subject.id
    const previous = drafts.current.get(id) ?? entries.current.get(id)?.reflection
    const now = Date.now()
    const draft = {
      subject,
      fields: { ...(previous?.fields ?? emptyFields()), [field]: value },
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    }
    drafts.current.set(id, draft)
    failures.current.delete(id)
    refreshDraftView()
    clearTimer(id)
    if (stageDraft(draft)) timers.current.set(id, window.setTimeout(() => void flush(id), 350))
    else void flush(id)
  }

  function editorState(id: string): { fields: ReflectionFields; status: ReflectionSaveStatus } {
    const draft = draftView.get(id)
    const reflection = entryView.get(id)?.reflection
    return {
      fields: draft?.fields ?? reflection?.fields ?? emptyFields(),
      status: draft ? (failures.current.has(id) ? 'failed' : 'saving')
        : loading ? 'loading' : reflection ? 'saved' : 'idle',
    }
  }

  function leaveEditor() {
    for (const id of drafts.current.keys()) void flush(id)
  }

  const saveBeforeReload = useCallback(() => {
    let recoverable = true
    for (const [id, draft] of drafts.current) {
      if (!stageDraft(draft)) recoverable = false
      void flush(id)
    }
    return recoverable
  }, [flush])

  async function remove(id: string) {
    deleting.current.add(id)
    clearTimer(id)
    try {
      await writes.current.get(id)
      await deleteReflection(id)
      const draft = drafts.current.get(id)
      if (draft) clearStagedDraft(draft)
      drafts.current.delete(id)
      failures.current.delete(id)
      refreshDraftView()
      const entry = entries.current.get(id)
      if (entry) publishEntries(new Map(entries.current).set(id, { ...entry, reflection: null }))
      return true
    } catch {
      setArchiveError(true)
      if (drafts.current.has(id)) failures.current.add(id)
      refreshDraftView()
      return false
    } finally {
      deleting.current.delete(id)
    }
  }

  async function retryArchive() {
    setArchiveError(false)
    await recordCompleted([...pendingCompletions.current.values()], true)
    await loadArchive()
    leaveEditor()
  }

  const archive = useMemo(() => {
    const merged = new Map(entryView)
    for (const [id, draft] of draftView) {
      if (!merged.has(id)) merged.set(id, { subject: draft.subject, reflection: null })
    }
    return [...merged.values()]
  }, [draftView, entryView])

  return {
    archive, loading, archiveError, recordCompleted, editorState,
    edit, flush, leaveEditor, remove, retryArchive, saveBeforeReload,
  }
}
