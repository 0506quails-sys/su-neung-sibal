import type { ArchiveEntry, ReflectableSubject, ReflectionFields, ReflectionRecord } from './reflections.ts'

const DATABASE = 'su-neung-sibal-reflections'
const STORE = 'archive'

function openArchive(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    let blocked = false
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'subject.id' })
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('Reflection database is blocked by another connection'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      if (blocked) request.result.close()
      else resolve(request.result)
    }
  })
}

async function transact<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, setResult: (result: T) => void) => void,
): Promise<T> {
  const database = await openArchive()

  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode)
      let result: T
      // A successful request alone does not mean the transaction has committed.
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(transaction.error ?? new Error('Reflection transaction was aborted'))

      try {
        work(transaction.objectStore(STORE), (value) => { result = value })
      } catch (error) {
        reject(error)
        transaction.abort()
      }
    })
  } finally {
    database.close()
  }
}

export function readArchive(): Promise<ArchiveEntry[]> {
  return transact('readonly', (store, setResult) => {
    const request = store.getAll()
    request.onsuccess = () => setResult(request.result)
  })
}

export async function saveCompletions(subjects: readonly ReflectableSubject[]): Promise<void> {
  if (!subjects.length) return

  await transact<void>('readwrite', (store) => {
    for (const subject of subjects) {
      const request = store.get(subject.id)
      request.onsuccess = () => {
        if (!request.result) store.put({ subject, reflection: null } satisfies ArchiveEntry)
      }
    }
  })
}

export function saveReflection(
  subject: ReflectableSubject,
  fields: ReflectionFields,
  now: number,
  firstEditAt = now,
): Promise<ReflectionRecord> {
  const contents = { ...fields }
  return transact('readwrite', (store, setResult) => {
    const request = store.get(subject.id)
    request.onsuccess = () => {
      const existing: ArchiveEntry | undefined = request.result
      const completedSubject = existing?.subject ?? subject
      const reflection: ReflectionRecord = {
        ...completedSubject,
        fields: contents,
        createdAt: existing?.reflection?.createdAt ?? firstEditAt,
        updatedAt: now,
      }

      store.put({ subject: completedSubject, reflection } satisfies ArchiveEntry)
      setResult(reflection)
    }
  })
}

export function deleteReflection(id: string): Promise<void> {
  return transact('readwrite', (store) => {
    const request = store.get(id)
    request.onsuccess = () => {
      const existing: ArchiveEntry | undefined = request.result
      if (existing?.reflection) store.put({ subject: existing.subject, reflection: null } satisfies ArchiveEntry)
    }
  })
}
