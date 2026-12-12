import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import {
  Archive, ArrowRight, BookOpen, CalendarDays, Check, ChevronRight, Clock3,
  Coffee, List, Monitor, Pause, Play, RotateCcw, Volume2,
} from 'lucide-react'
import { useAppData, useChime, useClock, useTransition, useWakeLock } from './browser.ts'
import { PwaControls } from './PwaControls.tsx'
import { ArchiveView, ReflectionEditor } from './ReflectionViews.tsx'
import { completedSubjects } from './reflections.ts'
import type { ReflectableSubject } from './reflections.ts'
import { kindLabels, MINUTE } from './schedule.ts'
import type { SegmentKind } from './schedule.ts'
import { applySettingsPatch, reconcileLearningDate } from './storage.ts'
import type { Settings } from './storage.ts'
import { clockTime, countdown, dateInputValue, formatDuration, parseStartAt, scheduleTime } from './time.ts'
import { buildSchedule, createSession, getTimerView, pauseSession, resumeSession } from './timer.ts'
import type { ScheduledSegment, TimerView } from './timer.ts'
import { useReflections } from './useReflections.ts'

const activeLabels: Record<SegmentKind, string> = {
  study: '공부 중',
  break: '쉬는 중',
  lunch: '쉬는 중',
  prep: '준비 중',
  transition: '준비 중',
}

interface TimerCardProps {
  view: TimerView | null
  rows: readonly ScheduledSegment[]
  startAt: number | null
  notice: boolean
  onPause: () => void
  onResume: () => void
  onReset: () => void
}

function TimerCard({ view, rows, startAt, notice, onPause, onResume, onReset }: TimerCardProps) {
  const phase = view?.phase ?? 'setup'
  const completed = phase === 'complete'
  const waiting = phase === 'waiting'
  const paused = phase === 'paused'
  const current = rows[Math.max(0, view?.index ?? 0)]
  const next = rows[view ? view.index + 1 : 1]
  const status = completed ? '완료'
    : waiting || phase === 'setup' ? '시작 대기'
    : paused ? '일시정지'
    : activeLabels[current.kind]
  const title = completed ? '오늘의 일정 완료' : waiting ? '국어 시작까지' : current.name
  const value = countdown(view?.remainingMs ?? current.minutes * MINUTE)
  const progress = view?.progress ?? 0
  const progressPercent = completed ? 100 : Math.floor(progress * 100)
  const hue = paused ? 'paused' : current?.kind ?? 'study'
  const action = completed ? { label: '새 일정 설정', icon: RotateCcw, click: onReset }
    : waiting ? { label: '예약 취소', icon: RotateCcw, click: onReset }
    : paused ? { label: '재개', icon: Play, click: onResume }
    : phase === 'running' ? { label: '일시정지', icon: Pause, click: onPause }
    : null

  return (
    <section className="timer-card" data-tone={hue} aria-labelledby="timer-title">
      <div className="timer-top">
        <span className="timer-status"><span aria-hidden="true" />{status}</span>
        {notice && !completed && <span className="transition-notice"><Check size={15} />새 구간 시작</span>}
        {(phase === 'setup' || waiting) && <span className="timer-kicker">{waiting ? '예약됨' : '미리보기'}</span>}
      </div>

      <div className="timer-center">
        <h2 id="timer-title" tabIndex={-1}>{title}</h2>
        <div
          className="timer-dial"
          style={{ '--progress': `${progress * 100}%` } as CSSProperties}
        >
          <div className="dial-face">
            {completed ? <Check size={77} strokeWidth={1.65} aria-hidden="true" /> : (
              <>
                <span className={`countdown${value.length > 7 ? ' countdown-small' : ''}`} role="timer">{value}</span>
                <span className="dial-label">{waiting ? '시작까지 남은 시간' : '남은 시간'}</span>
              </>
            )}
          </div>
        </div>
        <div className="timer-detail">
          {completed ? (
            <span>종료 시각 <strong>{scheduleTime(view!.endAt, startAt!)}</strong></span>
          ) : waiting ? (
            <span>시작 예정 <strong>{dateInputValue(startAt!)} {clockTime(startAt!)}</strong></span>
          ) : (
            <>
              <span>전체 <strong>{current.minutes}분</strong></span>
              <span>종료 예정 <strong>{startAt === null ? '—' : scheduleTime(current.endAt, startAt)}</strong></span>
            </>
          )}
        </div>
        {paused && (
          <div className="pause-info">
            정지 후 <span role="timer">{countdown(view!.pauseElapsedMs, Math.floor)}</span> 경과
            <span>지금 재개할 경우의 예상 시각이에요.</span>
          </div>
        )}
        {action && (
          <button className="button timer-action" onClick={action.click}>
            <action.icon size={18} aria-hidden="true" />{action.label}
          </button>
        )}
      </div>

      <div className="timer-bottom">
        <div className="timer-next">
          <ChevronRight size={18} aria-hidden="true" />
          {next ? (
            <div>
              <span>다음 구간</span>
              <strong>{next.name}{startAt !== null && ` · ${scheduleTime(next.startAt, startAt)}`}</strong>
            </div>
          ) : (
            <div><span>다음 구간</span><strong>{completed ? '모든 구간 완료' : '오늘의 마지막 구간'}</strong></div>
          )}
        </div>
        <div
          className="timer-percent"
          role="progressbar"
          aria-label="현재 구간 진행률"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPercent}
        >
          <span>진행률</span><strong>{progressPercent}%</strong>
        </div>
      </div>
      <span className="sr-only" role="status">{status} · {title}</span>
    </section>
  )
}

const segmentIcons = { study: BookOpen, break: Coffee, lunch: Coffee, prep: Clock3, transition: ArrowRight }

interface SchedulePanelProps {
  rows: readonly ScheduledSegment[]
  startAt: number | null
  view: TimerView | null
}

function SchedulePanel({ rows, startAt, view }: SchedulePanelProps) {
  const total = rows.reduce((sum, row) => sum + row.minutes, 0)
  const endAt = rows[rows.length - 1].endAt
  return (
    <section className="panel schedule-panel" aria-labelledby="schedule-title">
      <div className="section-heading schedule-heading">
        <div className="heading-icon"><List size={22} aria-hidden="true" /></div>
        <div>
          <h2 id="schedule-title">오늘의 전체 시간표</h2>
          <p>{startAt === null ? `기본 소요 ${formatDuration(total)}` : `${dateInputValue(startAt)} · 기본 소요 ${formatDuration(total)}`}</p>
        </div>
      </div>

      <ol className="schedule-list">
        {rows.map((row, index) => {
          const active = view?.index === index
          const finished = view !== null && index < view.index
          const Icon = finished ? Check : segmentIcons[row.kind]

          return (
            <li
              key={row.id}
              className="schedule-row"
              data-kind={row.kind}
              data-tone={active && view.phase === 'paused' ? 'paused' : row.kind}
              data-status={active ? 'current' : finished ? 'done' : 'upcoming'}
              aria-current={active ? 'step' : undefined}
            >
              <span className="segment-icon"><Icon size={17} aria-hidden="true" /></span>
              <div className="segment-name">
                <strong>{row.name}</strong>
                <span className="segment-kind">{kindLabels[row.kind]}</span>
              </div>
              <div className="segment-times">
                <span className="segment-range">
                  {startAt === null ? '—' : `${scheduleTime(row.startAt, startAt)} – ${scheduleTime(row.endAt, startAt)}`}
                </span>
                <span className="segment-meta">
                  {row.minutes}분
                  {active && <span className="row-tag">{view.phase === 'paused' ? '일시정지' : '현재'}</span>}
                  {finished && <span className="done-tag">완료</span>}
                  {view && !active && !finished && <span className="sr-only">예정</span>}
                </span>
              </div>
            </li>
          )
        })}
      </ol>

      <div className="schedule-end">
        <Clock3 size={19} aria-hidden="true" />
        <div>
          <strong>{view?.phase === 'complete' ? '하루 전체 종료' : '하루 전체 종료 예정'}</strong>
          {view?.phase === 'paused' && <span>지금 재개할 경우</span>}
        </div>
        <strong>{startAt === null ? '—' : scheduleTime(endAt, startAt)}</strong>
      </div>
    </section>
  )
}

type StartPrompt = 'past' | 'ended' | 'invalid' | null

interface StartFormProps {
  settings: Settings
  update: (patch: Partial<Settings>) => void
  prompt: StartPrompt
  onStart: (continuePast: boolean) => void
  onNow: () => void
}

function StartForm({ settings, update, prompt, onStart, onNow }: StartFormProps) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onStart(false)
  }

  return (
    <section className="panel settings-panel" aria-labelledby="settings-title">
      <div className="section-heading">
        <div className="heading-icon"><CalendarDays size={21} aria-hidden="true" /></div>
        <div>
          <h2 id="settings-title" tabIndex={-1}>시작 설정</h2>
          <p>국어 공부를 시작할 날짜와 시각</p>
        </div>
      </div>
      <form onSubmit={submit} noValidate>
        <div className="start-fields">
          <label>
            시작 날짜
            <input
              type="date"
              value={settings.date}
              onChange={(event) => update({ date: event.currentTarget.value })}
              required
              aria-invalid={prompt === 'invalid'}
            />
          </label>
          <label>
            시작 시각
            <input
              type="time"
              value={settings.time}
              onChange={(event) => update({ time: event.currentTarget.value })}
              required
              aria-invalid={prompt === 'invalid'}
            />
          </label>
        </div>
        <label className="toggle-row language-toggle">
          <span>제2외국어·한문 포함</span>
          <input
            type="checkbox"
            role="switch"
            checked={settings.includeLanguage}
            onChange={(event) => update({ includeLanguage: event.currentTarget.checked })}
          />
          <span className="switch" aria-hidden="true" />
        </label>
        {prompt === 'past' ? (
          <div className="start-prompt">
            <p role="status">입력한 시작 시각이 이미 지났어요.</p>
            <div className="start-buttons past-buttons">
              <button type="button" className="button primary" onClick={() => onStart(true)}>입력한 시각 기준으로 이어서 진행</button>
              <button type="button" className="button secondary" onClick={onNow}>지금부터 새로 시작</button>
            </div>
          </div>
        ) : (
          <>
            {prompt && (
              <p className="start-error" role="alert">
                {prompt === 'ended' ? '이 시각의 전체 일정이 이미 끝났어요. 시작 시각을 다시 설정해 주세요.' : '기기에서 사용할 수 있는 날짜와 시각을 입력해 주세요.'}
              </p>
            )}
            <div className="start-buttons">
              <button type="submit" className="button primary"><CalendarDays size={17} aria-hidden="true" />설정한 시각으로 시작</button>
              <button type="button" className="button secondary" onClick={onNow}><Play size={17} aria-hidden="true" />지금 시작</button>
            </div>
          </>
        )}
      </form>
    </section>
  )
}

interface PreferencesProps {
  sound: boolean
  keepAwake: boolean
  wakeLock: { supported: boolean; active: boolean }
  sessionActive: boolean
  resetAvailable: boolean
  onSound: (enabled: boolean) => void
  onAwake: (enabled: boolean) => void
  onReset: () => void
}

function Preferences({
  sound, keepAwake, wakeLock, sessionActive, resetAvailable, onSound, onAwake, onReset,
}: PreferencesProps) {
  const wakeMessage = !wakeLock.supported ? '이 브라우저에서는 사용할 수 없어요.'
    : wakeLock.active ? '화면 꺼짐 방지 작동 중'
    : keepAwake && sessionActive ? '화면 꺼짐 방지가 현재 꺼져 있어요.'
    : '일정이 열려 있는 동안 화면 유지'
  return (
    <section className="panel preferences" aria-label="타이머 옵션">
      <label className="toggle-row">
        <Volume2 size={19} className="preference-icon" aria-hidden="true" />
        <span>전환 알림음<small>앱 화면에서 구간이 바뀔 때 재생</small></span>
        <input type="checkbox" role="switch" checked={sound} onChange={(event) => onSound(event.currentTarget.checked)} />
        <span className="switch" aria-hidden="true" />
      </label>
      <label className="toggle-row">
        <Monitor size={19} className="preference-icon" aria-hidden="true" />
        <span>화면 꺼짐 방지<small>{wakeMessage}</small></span>
        <input
          type="checkbox"
          role="switch"
          checked={keepAwake && wakeLock.supported}
          disabled={!wakeLock.supported}
          onChange={(event) => onAwake(event.currentTarget.checked)}
        />
        <span className="switch" aria-hidden="true" />
      </label>
      {resetAvailable && (
        <button type="button" className="reset-button" onClick={onReset}>
          <RotateCcw size={17} aria-hidden="true" />일정 초기화
        </button>
      )}
    </section>
  )
}

export default function App() {
  const [now, setNow] = useClock()
  const { data, change, save, storageAvailable } = useAppData(now)
  const [prompt, setPrompt] = useState<StartPrompt>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [selectedSubject, setSelectedSubject] = useState<ReflectableSubject | null>(null)
  const [pinnedSubject, setPinnedSubject] = useState<ReflectableSubject | null>(null)
  const [dismissedSubject, setDismissedSubject] = useState<string | null>(null)
  const focusAfterChange = useRef(false)
  const focusAfterNavigation = useRef(false)
  const resetting = useRef(false)
  const { settings, session } = data
  const confirmedStart = session?.startAt
  const startAt = session?.startAt ?? parseStartAt(settings.date, settings.time)
  const view = session ? getTimerView(session, now) : null
  const rows = view?.rows ?? buildSchedule(startAt ?? 0, settings.includeLanguage)
  const sessionActive = view !== null && view.phase !== 'complete'
  const { unlock, play } = useChime(settings.sound)
  const notice = useTransition(session, view, now, settings.sound, play)
  const wakeLock = useWakeLock(settings.keepAwake && sessionActive)
  const reflections = useReflections()
  const { recordCompleted, saveBeforeReload } = reflections
  const index = view?.index
  // End times of completed rows stay fixed while an ongoing segment counts down or is paused.
  const completed = useMemo(() => session && view ? completedSubjects(session, view) : [], [session, index])
  const current = view?.rows[view.index]
  const suggestedSubject = view?.phase === 'complete' || (current && current.kind !== 'study')
    ? completed.at(-1) : undefined
  const inlineSubject = pinnedSubject?.sessionId === session?.id && pinnedSubject
    ? pinnedSubject : suggestedSubject?.id === dismissedSubject ? undefined : suggestedSubject
  const inlineIndex = inlineSubject ? rows.findIndex((row) => row.id === inlineSubject.segmentId) : -1
  const nextStarted = !!view && inlineIndex >= 0 && rows.slice(inlineIndex + 1, view.index + 1).some((row) => row.kind === 'study')
  const nextStudy = inlineIndex >= 0 && !nextStarted ? rows.slice(inlineIndex + 1).find((row) => row.kind === 'study') : undefined
  const saveForUpdate = useCallback(() => {
    const timerSaved = save()
    return saveBeforeReload() && timerSaved
  }, [save, saveBeforeReload])

  useEffect(() => { void recordCompleted(completed) }, [completed, recordCompleted])
  useEffect(() => { setPrompt(null) }, [settings.date])

  useEffect(() => {
    if (!focusAfterNavigation.current) return
    focusAfterNavigation.current = false
    document.getElementById(archiveOpen ? 'archive-title' : 'timer-title')?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [archiveOpen])

  useEffect(() => {
    if (!focusAfterChange.current) return
    focusAfterChange.current = false
    const heading = document.getElementById(confirmedStart === undefined ? 'settings-title' : 'timer-title')
    heading?.focus({ preventScroll: true })
    if (confirmedStart === undefined) {
      heading?.scrollIntoView({ block: 'center' })
    } else {
      window.scrollTo(0, 0)
    }
  }, [confirmedStart])

  function updateSettings(patch: Partial<Settings>) {
    const changedAt = Date.now()
    change((current) => applySettingsPatch(current, patch, changedAt))
  }

  function updateStartSettings(patch: Partial<Settings>) {
    setPrompt(null)
    updateSettings(patch)
  }

  function start(at: number, clickedAt: number) {
    if (settings.sound) unlock()
    setNow(clickedAt)
    setPrompt(null)
    focusAfterChange.current = true
    change((current) => current.session ? current : {
      ...current,
      session: createSession(at, current.settings.includeLanguage),
    })
  }

  function startConfigured(continuePast: boolean) {
    const clickedAt = Date.now()
    const setup = reconcileLearningDate(data, clickedAt).settings
    const at = parseStartAt(setup.date, setup.time)
    if (at === null) {
      setPrompt('invalid')
      return
    }

    const timeline = buildSchedule(at, setup.includeLanguage)
    if (clickedAt >= timeline[timeline.length - 1].endAt) {
      setPrompt('ended')
    } else if (clickedAt > at && !continuePast) {
      setPrompt('past')
    } else {
      start(at, clickedAt)
    }
  }

  function startNow() {
    const clickedAt = Date.now()
    start(clickedAt, clickedAt)
  }

  function updateSession(action: typeof pauseSession) {
    const clickedAt = Date.now()
    setNow(clickedAt)
    change((current) => {
      if (!current.session) return current
      const updated = action(current.session, clickedAt)
      return updated === current.session ? current : { ...current, session: updated }
    })
  }

  async function reset() {
    if (!session || resetting.current) return
    const phase = getTimerView(session, Date.now()).phase
    if ((phase === 'running' || phase === 'paused')
      && !window.confirm('진행 중인 일정을 초기화하고 시작 설정으로 돌아갈까요?')) return

    resetting.current = true
    reflections.leaveEditor()
    await recordCompleted(completedSubjects(session, getTimerView(session, Date.now())), true)
    focusAfterChange.current = true
    change((current) => current.session?.id === session.id ? { ...current, session: null } : current)
    setPrompt(null)
    setPinnedSubject(null)
    setDismissedSubject(null)
    resetting.current = false
  }

  function navigate(open: boolean) {
    reflections.leaveEditor()
    focusAfterNavigation.current = true
    setSelectedSubject(null)
    setArchiveOpen(open)
  }

  async function finish(subject: ReflectableSubject, inArchive: boolean) {
    if (!await reflections.flush(subject.id)) return
    if (inArchive) {
      setSelectedSubject((selected) => selected?.id === subject.id ? null : selected)
    } else {
      setDismissedSubject(subject.id)
      setPinnedSubject((pinned) => pinned?.id === subject.id ? null : pinned)
    }
  }

  async function remove(subject: ReflectableSubject) {
    if (!window.confirm(`${subject.subject} 회고를 삭제할까요?`)) return
    if (await reflections.remove(subject.id)) {
      setSelectedSubject((selected) => selected?.id === subject.id ? null : selected)
    }
  }

  function editor(subject: ReflectableSubject, inArchive = false) {
    return (
      <ReflectionEditor
        key={subject.id}
        subject={subject}
        {...reflections.editorState(subject.id)}
        inArchive={inArchive}
        nextStarted={!inArchive && nextStarted}
        nextStudy={!inArchive && nextStudy && startAt !== null
          ? { subject: nextStudy.name, time: scheduleTime(nextStudy.startAt, startAt) } : undefined}
        onEdit={(field, value) => reflections.edit(subject, field, value)}
        onRetry={() => void reflections.flush(subject.id)}
        onFinish={() => void finish(subject, inArchive)}
      />
    )
  }

  return (
    <div className="app-shell">
      <header className="masthead">
        <div className="masthead-inner">
          <div className="brand">
            <img className="brand-icon" src={`${import.meta.env.BASE_URL}icons/timer-192.png`} width={46} height={46} alt="" />
            <div>
              <h1>수능 시간표 타이머</h1>
              <span className="year-label">2028학년도 기준</span>
            </div>
          </div>
          <div className="current-clock">
            <span>현재 시각</span>
            <time dateTime={new Date(now).toISOString()}>{clockTime(now, true)}</time>
          </div>
        </div>
        <PwaControls save={saveForUpdate} navigation={!archiveOpen && (
          <button type="button" className="button secondary" onClick={() => navigate(true)}>
            <Archive size={16} aria-hidden="true" />아카이브
          </button>
        )} />
      </header>

      {!storageAvailable && (
        <div className="storage-warning" role="status">브라우저에 저장할 수 없어 새로고침하면 설정과 진행 상태가 사라져요.</div>
      )}

      {archiveOpen ? (
        <main>
          <div className="archive-timer" data-tone={view?.phase === 'paused' ? 'paused' : current?.kind ?? 'study'}>
            <Clock3 size={18} aria-hidden="true" />
            <div className="archive-timer-value" role="timer">
              <strong>{current?.name ?? (view?.phase === 'complete' ? '오늘의 일정 완료' : '시작 대기')}</strong>
              {view?.phase === 'paused' && <span>일시정지</span>}
              {view && view.phase !== 'complete' && <time>{countdown(view.remainingMs)}</time>}
            </div>
          </div>
          <ArchiveView
            entries={reflections.archive}
            loading={reflections.loading}
            error={reflections.archiveError}
            editingId={selectedSubject?.id ?? null}
            editor={selectedSubject && editor(selectedSubject, true)}
            onEdit={(subject) => {
              reflections.leaveEditor()
              setSelectedSubject((selected) => selected?.id === subject.id ? null : subject)
            }}
            onDelete={(subject) => void remove(subject)}
            onBack={() => navigate(false)}
            onRetry={() => void reflections.retryArchive()}
          />
        </main>
      ) : (
        <main className={inlineSubject ? 'workspace has-reflection' : 'workspace'}>
          <div className="focus-column" data-session={sessionActive ? 'active' : undefined}>
            <TimerCard
              view={view}
              rows={rows}
              startAt={startAt}
              notice={notice}
              onPause={() => updateSession(pauseSession)}
              onResume={() => updateSession(resumeSession)}
              onReset={reset}
            />
            {!session && (
              <StartForm
                settings={settings}
                update={updateStartSettings}
                prompt={prompt}
                onStart={startConfigured}
                onNow={startNow}
              />
            )}
            <Preferences
              sound={settings.sound}
              keepAwake={settings.keepAwake}
              wakeLock={wakeLock}
              sessionActive={sessionActive}
              resetAvailable={view?.phase === 'running' || view?.phase === 'paused'}
              onSound={(sound) => {
                if (sound) unlock()
                updateSettings({ sound })
              }}
              onAwake={(keepAwake) => updateSettings({ keepAwake })}
              onReset={reset}
            />
          </div>
          {inlineSubject && (
            <div className="reflection-slot" onFocusCapture={() => setPinnedSubject(inlineSubject)}>
              {editor(inlineSubject)}
            </div>
          )}
          <SchedulePanel rows={rows} startAt={startAt} view={view} />
        </main>
      )}
    </div>
  )
}
