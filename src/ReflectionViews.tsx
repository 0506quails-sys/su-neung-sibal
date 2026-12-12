import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Archive, ArrowLeft, BookOpen, ChevronDown, PencilLine, Trash2 } from 'lucide-react'
import { hasReflectionContent } from './reflections.ts'
import type { ArchiveEntry, ReflectableSubject, ReflectionField, ReflectionFields } from './reflections.ts'
import './reflections.css'

const questions: readonly { field: ReflectionField; label: string; hint: string }[] = [
  {
    field: 'learned',
    label: '새로 배운 점',
    hint: '새롭게 이해한 개념이나 발견한 풀이 방법을 적어보세요.',
  },
  {
    field: 'difficult',
    label: '어려웠던 점 · 개선할 점',
    hint: '막혔던 부분, 반복한 실수, 바꾸고 싶은 공부 방법을 적어보세요.',
  },
  {
    field: 'nextAction',
    label: '다음 공부에서 실천할 것',
    hint: '다음에 바로 실천할 행동 한 가지를 적어보세요.',
  },
]

interface ReflectionEditorProps {
  subject: ReflectableSubject
  fields: ReflectionFields
  status: 'loading' | 'idle' | 'saving' | 'saved' | 'failed'
  nextStarted?: boolean
  nextStudy?: { subject: string; time: string }
  inArchive?: boolean
  onEdit: (field: ReflectionField, value: string) => void
  onRetry: () => void
  onFinish: () => void
}

const saveLabels: Record<ReflectionEditorProps['status'], string> = {
  loading: '회고를 불러오는 중',
  idle: '입력하면 자동으로 저장돼요.',
  saving: '저장 중',
  saved: '저장됨',
  failed: '저장 실패',
}

export function ReflectionEditor({
  subject, fields, status, nextStarted, nextStudy, inArchive, onEdit, onRetry, onFinish,
}: ReflectionEditorProps) {
  const id = useId()
  const editor = useRef<HTMLElement>(null)
  const Heading = inArchive ? 'h6' : 'h2'

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return

    // On touch devices the keyboard can shrink the visible viewport without resizing the page.
    const revealField = () => {
      const focused = document.activeElement
      if (!(focused instanceof HTMLTextAreaElement) || !editor.current?.contains(focused)) return

      const visibleBottom = viewport.offsetTop + viewport.height - 16
      const bounds = focused.getBoundingClientRect()
      const maxScroll = bounds.top - viewport.offsetTop - (inArchive ? 84 : 12)
      const scroll = Math.min(bounds.bottom - visibleBottom, maxScroll)
      if (scroll > 0) window.scrollBy({ top: scroll, behavior: 'instant' })
    }

    viewport.addEventListener('resize', revealField)
    return () => viewport.removeEventListener('resize', revealField)
  }, [inArchive])

  return (
    <section
      ref={editor}
      className={inArchive ? 'reflection-panel reflection-panel-embedded' : 'panel reflection-panel'}
      aria-labelledby={id}
    >
      <div className="section-heading">
        <span className="heading-icon"><PencilLine size={20} aria-hidden="true" /></span>
        <div>
          <Heading id={id}>{subject.subject} 공부 돌아보기</Heading>
          <p>원하는 항목만 작성할 수 있어요.</p>
        </div>
      </div>

      <div role="status">
        {nextStarted && <p className="reflection-notice">다음 과목이 시작됐어요</p>}
      </div>
      {nextStudy && <p className="reflection-next">다음 공부 <strong>{nextStudy.subject} · {nextStudy.time} 시작</strong></p>}

      <div className="reflection-fields">
        {questions.map(({ field, label, hint }) => {
          const fieldId = `${id}-${field}`
          return (
            <div className="reflection-field" data-field={field} key={field}>
              <label htmlFor={fieldId}>{label}</label>
              <p id={`${fieldId}-hint`}>{hint}</p>
              <textarea
                id={fieldId}
                aria-describedby={`${fieldId}-hint`}
                rows={3}
                value={fields[field]}
                disabled={status === 'loading'}
                onChange={(event) => onEdit(field, event.currentTarget.value)}
              />
            </div>
          )
        })}
      </div>

      <div className="reflection-footer">
        <p role="status" className="reflection-save-status" data-status={status}>
          {saveLabels[status]}
        </p>
        <div className="reflection-actions">
          {status === 'failed' && <button type="button" className="button secondary" onClick={onRetry}>다시 저장</button>}
          <button type="button" className="button primary" onClick={onFinish}>작성 마치기</button>
        </div>
      </div>
    </section>
  )
}

interface ArchiveViewProps {
  entries: ArchiveEntry[]
  loading: boolean
  error: boolean
  editingId: string | null
  editor: ReactNode
  onEdit: (subject: ReflectableSubject) => void
  onDelete: (subject: ReflectableSubject) => void
  onBack: () => void
  onRetry: () => void
}

function groupSessions(entries: ArchiveEntry[]) {
  const grouped = new Map<string, Map<string, ArchiveEntry[]>>()
  const ordered = [...entries].sort((a, b) => (
    b.subject.studyDate.localeCompare(a.subject.studyDate)
      || b.subject.sessionStartAt - a.subject.sessionStartAt
      || a.subject.sessionId.localeCompare(b.subject.sessionId)
      || a.subject.completedAt - b.subject.completedAt
  ))

  for (const entry of ordered) {
    const { studyDate, sessionId } = entry.subject
    const day = grouped.get(studyDate) ?? new Map<string, ArchiveEntry[]>()
    const session = day.get(sessionId) ?? []
    session.push(entry)
    day.set(sessionId, session)
    grouped.set(studyDate, day)
  }

  return grouped
}

function ArchiveField({ field, label, text }: { field: ReflectionField; label: string; text: string }) {
  const id = useId()
  const paragraph = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)

  useEffect(() => {
    const content = paragraph.current
    if (!content) return

    const measure = () => {
      const style = getComputedStyle(content)
      const previewHeight = Number.parseFloat(style.lineHeight) * Number(style.getPropertyValue('--archive-preview-lines'))
      setOverflows(content.getBoundingClientRect().height > previewHeight + 1)
    }
    measure()
    if (typeof ResizeObserver !== 'function') return

    const observer = new ResizeObserver(measure)
    observer.observe(content)
    return () => observer.disconnect()
  }, [text])

  return (
    <section className="archive-field" data-field={field} aria-labelledby={`${id}-title`}>
      <h6 id={`${id}-title`}>{label}</h6>
      <div className="archive-field-body" id={`${id}-content`} data-collapsed={!expanded} data-overflow={overflows}>
        <p ref={paragraph}>{text}</p>
      </div>
      {overflows && (
        <button
          type="button"
          className="button archive-field-toggle"
          aria-describedby={`${id}-title`}
          aria-controls={`${id}-content`}
          aria-expanded={expanded}
          onClick={(event) => {
            const button = event.currentTarget
            setExpanded(!expanded)
            if (expanded) requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest' }))
          }}
        >
          <ChevronDown size={15} aria-hidden="true" />{expanded ? '접기' : '더 보기'}
        </button>
      )}
    </section>
  )
}

export function ArchiveView({ entries, loading, error, editingId, editor, onEdit, onDelete, onBack, onRetry }: ArchiveViewProps) {
  const days = useMemo(() => groupSessions(entries), [entries])
  const hasWrittenReflection = entries.some(({ reflection }) => reflection && hasReflectionContent(reflection.fields))

  return (
    <section className="panel archive-view" aria-labelledby="archive-title">
      <div className="archive-heading">
        <div className="section-heading">
          <span className="heading-icon"><Archive size={21} aria-hidden="true" /></span>
          <div>
            <h2 id="archive-title" tabIndex={-1}>날짜별 아카이브</h2>
            <p>회고는 현재 기기와 브라우저에 저장돼요.</p>
          </div>
        </div>
        <button type="button" className="button secondary" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" />타이머로 돌아가기
        </button>
      </div>

      {loading && <p className="archive-message" role="status">회고를 불러오는 중이에요.</p>}
      {error && (
        <div className="archive-message archive-error">
          <p role="alert">회고 저장소를 확인하지 못했어요.</p>
          <button type="button" className="button secondary" onClick={onRetry}>다시 시도</button>
        </div>
      )}
      {!loading && !error && !hasWrittenReflection && (
        <p className="archive-message">아직 작성한 회고가 없어요</p>
      )}

      {Array.from(days, ([date, sessions]) => (
        <div key={date} className="archive-day" data-study-date={date}>
          <h3><time dateTime={date}>{date}</time></h3>
          {Array.from(sessions, ([sessionId, subjects], index) => (
            <div key={sessionId} className="archive-session" data-session-id={sessionId}>
              <h4>
                <time>{subjects[0].subject.sessionStartTime}</time> 시작
                {sessions.size > 1 && <span>세션 {sessions.size - index}</span>}
              </h4>
              <ul className="archive-subjects">
                {subjects.map(({ subject, reflection }) => {
                  const editing = editingId === subject.id
                  const written = reflection && hasReflectionContent(reflection.fields)
                  return (
                    <li key={subject.id} className="archive-entry" data-segment-id={subject.segmentId}>
                      <div className="archive-entry-row">
                        <div className="archive-entry-content">
                          <h5><BookOpen size={16} aria-hidden="true" />{subject.subject}</h5>
                          {!written && <p className="archive-unwritten">미작성</p>}
                        </div>
                        <div className="reflection-actions">
                          <button
                            type="button"
                            className="button secondary"
                            aria-expanded={editing}
                            onClick={() => onEdit(subject)}
                          >
                            {written ? '보기·수정' : '작성'}
                          </button>
                          {reflection && (
                            <button type="button" className="button archive-delete" onClick={() => onDelete(subject)}>
                              <Trash2 size={15} aria-hidden="true" />삭제
                            </button>
                          )}
                        </div>
                      </div>
                      {written && (
                        <div className="archive-fields">
                          {questions.map(({ field, label }) => {
                            const value = reflection.fields[field]
                            return value.trim() && <ArchiveField key={field} field={field} label={label} text={value} />
                          })}
                        </div>
                      )}
                      {editing && editor}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}
