import type { CSSProperties } from 'react'
import { Check, ChevronRight, Pause, Play, RotateCcw, Square } from 'lucide-react'
import { MINUTE } from './schedule.ts'
import type { SegmentKind } from './schedule.ts'
import { clockTime, countdown, dateInputValue, scheduleTime } from './time.ts'
import type { ScheduledSegment, TimerView } from './timer.ts'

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
  onWarmupStart: () => void
  onWarmupEnd: () => void
}

export function TimerCard({
  view, rows, startAt, notice, onPause, onResume, onReset, onWarmupStart, onWarmupEnd,
}: TimerCardProps) {
  const phase = view?.phase ?? 'setup'
  const completed = phase === 'complete'
  const waiting = phase === 'waiting'
  const warmup = phase === 'warmup'
  const paused = phase === 'paused'
  const first = rows[0]
  const canWarmup = waiting && first.kind === 'prep'
  const current = rows[Math.max(0, view?.index ?? 0)]
  const next = rows[view ? view.index + 1 : 1]
  const status = completed ? '완료'
    : warmup ? '예열 중'
    : waiting || phase === 'setup' ? '시작 대기'
    : paused ? '일시정지'
    : activeLabels[current.kind]
  const title = completed ? '오늘의 일정 완료'
    : warmup ? '예열 시간'
    : waiting ? `${first.name} 시작까지`
    : current.name
  const value = countdown(view?.remainingMs ?? current.minutes * MINUTE)
  const progress = view?.progress ?? 0
  const progressPercent = completed ? 100 : Math.floor(progress * 100)
  const hue = warmup ? 'warmup' : paused ? 'paused' : current?.kind ?? 'study'
  const action = completed ? { label: '새 일정 설정', icon: RotateCcw, click: onReset }
    : canWarmup ? { label: '예열 시작', icon: Play, click: onWarmupStart }
    : waiting ? { label: '예약 취소', icon: RotateCcw, click: onReset }
    : warmup ? { label: '예열 종료', icon: Square, click: onWarmupEnd }
    : paused ? { label: '재개', icon: Play, click: onResume }
    : phase === 'running' ? { label: '일시정지', icon: Pause, click: onPause }
    : null

  return (
    <section className="timer-card" data-tone={hue} aria-labelledby="timer-title">
      <div className="timer-top">
        <span className="timer-status"><span aria-hidden="true" />{status}</span>
        {notice && !completed && !warmup && <span className="transition-notice"><Check size={15} />새 구간 시작</span>}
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
                <span className="dial-label">
                  {warmup ? `${first.name} 시작까지` : waiting ? '시작까지 남은 시간' : '남은 시간'}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="timer-detail">
          {completed ? (
            <span>종료 시각 <strong>{scheduleTime(view!.endAt, startAt!)}</strong></span>
          ) : warmup ? (
            <span className="warmup-elapsed">예열 경과 <strong>{countdown(view!.warmupElapsedMs, Math.floor)}</strong></span>
          ) : waiting ? (
            <span>시작 예정 <strong>{dateInputValue(first.startAt)} {clockTime(first.startAt)}</strong></span>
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
          <div className="timer-actions">
            <button type="button" className="button timer-action" onClick={action.click}>
              <action.icon size={18} aria-hidden="true" />{action.label}
            </button>
            {canWarmup && (
              <button type="button" className="button secondary" onClick={onReset}>
                <RotateCcw size={17} aria-hidden="true" />예약 취소
              </button>
            )}
          </div>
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
