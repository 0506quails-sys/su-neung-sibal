import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSegments, MINUTE } from '../src/schedule.ts'
import { decodeData, defaultData } from '../src/storage.ts'
import { countdown, parseStartAt, scheduleTime } from '../src/time.ts'
import { buildSchedule, createSession, getTimerView, pauseSession, resumeSession } from '../src/timer.ts'
import type { Session } from '../src/timer.ts'

const date = '2026-12-09'
const start = parseStartAt(date, '08:40')!
const at = (time: string) => parseStartAt(date, time)!

test('기본 14개 구간과 선택 과목 3개의 시각 및 총 소요 시간이 정확하다', () => {
  const expected = [
    ['국어', 80, '08:40', '10:00'],
    ['휴식', 20, '10:00', '10:20'],
    ['수학 준비', 10, '10:20', '10:30'],
    ['수학', 100, '10:30', '12:10'],
    ['점심', 50, '12:10', '13:00'],
    ['영어 준비', 10, '13:00', '13:10'],
    ['영어', 70, '13:10', '14:20'],
    ['휴식', 20, '14:20', '14:40'],
    ['한국사 준비', 10, '14:40', '14:50'],
    ['한국사', 30, '14:50', '15:20'],
    ['통합사회 전환·준비', 15, '15:20', '15:35'],
    ['통합사회', 40, '15:35', '16:15'],
    ['통합과학 전환·준비', 15, '16:15', '16:30'],
    ['통합과학', 40, '16:30', '17:10'],
    ['휴식', 15, '17:10', '17:25'],
    ['제2외국어·한문 준비', 10, '17:25', '17:35'],
    ['제2외국어·한문', 30, '17:35', '18:05'],
  ]

  for (const [language, length, total] of [[false, 14, 510], [true, 17, 565]] as const) {
    const rows = buildSchedule(start, language)
    assert.deepEqual(rows.map((row) => [
      row.name, row.minutes, scheduleTime(row.startAt, start), scheduleTime(row.endAt, start),
    ]), expected.slice(0, length))
    assert.equal(rows.length, length)
    assert.equal(rows[length - 1].endAt - start, total * MINUTE)
  }

  assert.deepEqual(getSegments(false).filter((row) => row.kind === 'transition').map((row) => row.id), [
    'social-prep', 'science-prep',
  ])
  assert.equal(defaultData(start).settings.includeLanguage, false)
})

test('시작 시각을 바꾸면 모든 구간이 같은 차이만큼 이동한다', () => {
  const delta = 37 * MINUTE
  const rows = buildSchedule(start, true)
  const moved = buildSchedule(start + delta, true)
  rows.forEach((row, index) => {
    assert.equal(moved[index].startAt - row.startAt, delta)
    assert.equal(moved[index].endAt - row.endAt, delta)
  })
})

test('시작과 종료 경계에서 정확한 구간 및 초 단위 표시를 계산한다', () => {
  const session = createSession(start, true)
  const waiting = getTimerView(session, start - 1001)
  assert.equal(waiting.phase, 'waiting')
  assert.equal(countdown(waiting.remainingMs), '0:02')
  assert.equal(getTimerView(session, start - 1).index, -1)
  const beginning = getTimerView(session, start)
  assert.equal(beginning.index, 0)
  assert.equal(countdown(beginning.remainingMs), '80:00')
  assert.equal(countdown(getTimerView(session, start + 1000).remainingMs), '79:59')

  const rows = beginning.rows
  rows.forEach((row, index) => {
    const before = getTimerView(session, row.endAt - 1)
    assert.equal(before.index, index)
    assert.equal(countdown(before.remainingMs), '0:01')
    const atBoundary = getTimerView(session, row.endAt)
    assert.equal(atBoundary.index, index + 1)
    assert.equal(atBoundary.remainingMs, (rows[index + 1]?.minutes ?? 0) * MINUTE)
    assert.equal(atBoundary.progress, rows[index + 1] ? 0 : 1)
  })

  const math = getTimerView(session, at('10:30'))
  assert.equal(countdown(math.remainingMs), '100:00')
  assert.equal(getTimerView(session, at('18:05')).phase, 'complete')
  assert.equal(countdown(getTimerView(session, at('22:00')).remainingMs), '0:00')
  assert.equal(countdown(-1000), '0:00')
})

test('오래 정지해도 남은 시간과 진행률이 고정되고 재개 예상 시각이 갱신된다', () => {
  const session = createSession(at('09:00'), false)
  const stopped = pauseSession(session, at('09:30'))
  const paused = getTimerView(stopped, at('20:40'))
  assert.equal(paused.phase, 'paused')
  assert.equal(paused.rows[paused.index].id, 'korean')
  assert.equal(countdown(paused.remainingMs), '50:00')
  assert.equal(paused.progress, 0.375)
  assert.equal(paused.pauseElapsedMs, 670 * MINUTE)
  assert.equal(paused.rows[0].endAt, at('21:30'))

  const resumed = resumeSession(stopped, at('09:40'))
  const playing = getTimerView(resumed, at('09:40'))
  assert.equal(countdown(playing.remainingMs), '50:00')
  assert.equal(playing.progress, 0.375)
  assert.equal(playing.rows[0].endAt, at('10:30'))
  assert.equal(playing.rows[1].startAt, at('10:30'))
  assert.equal(playing.endAt, at('17:40'))
})

test('반복 정지를 현재 구간에 누적하고 완료 구간의 시각을 보존한다', () => {
  const original = createSession(start, false)
  let session = resumeSession(pauseSession(original, at('09:00')), at('09:07'))
  session = resumeSession(pauseSession(session, at('09:11')), at('09:14'))
  assert.equal(session.pauseMsBySegment[0], 10 * MINUTE)

  const afterKorean = getTimerView(session, at('10:10'))
  assert.equal(afterKorean.index, 1)
  assert.equal(afterKorean.rows[0].startAt, start)
  assert.equal(afterKorean.rows[0].endAt, at('10:10'))
  const paused = pauseSession(session, at('10:15'))
  assert.equal(pauseSession(paused, at('10:16')), paused)

  const duringPause = getTimerView(paused, at('10:27'))
  assert.deepEqual(duringPause.rows[0], afterKorean.rows[0])
  assert.equal(duringPause.rows[1].startAt, afterKorean.rows[1].startAt)
  assert.equal(duringPause.rows[1].endAt, at('10:42'))
  assert.equal(duringPause.endAt, at('17:32'))
  assert.equal(countdown(duringPause.remainingMs), '15:00')

  session = resumeSession(paused, at('10:27'))
  assert.equal(resumeSession(session, at('10:28')), session)

  const resumed = getTimerView(session, at('10:27'))
  assert.deepEqual(resumed.rows, duringPause.rows)
  resumed.rows.slice(2).forEach((row, offset) => {
    assert.equal(row.startAt, afterKorean.rows[offset + 2].startAt + 12 * MINUTE)
    assert.equal(row.endAt, afterKorean.rows[offset + 2].endAt + 12 * MINUTE)
  })
  assert.equal(getTimerView(session, at('10:42')).rows[2].id, 'math-prep')
  assert.equal(getTimerView(session, at('10:42')).index, 2)
})

test('공부, 휴식, 점심, 준비 및 전환 구간을 정지하며 대기와 완료에는 정지를 적용하지 않는다', () => {
  const session = createSession(start, false)
  for (const row of buildSchedule(start, false)) {
    const paused = pauseSession(session, row.startAt)
    assert.equal(getTimerView(paused, row.endAt + 1000).remainingMs, row.minutes * MINUTE)
  }
  assert.equal(pauseSession(session, start - 1), session)
  assert.equal(pauseSession(session, at('17:10')), session)
})

function reload(session: Session, now: number) {
  const data = { ...defaultData(now), session }
  return decodeData(JSON.stringify(data), now).session!
}

test('저장 후 대기, 진행, 정지 상태를 복원하며 지난 구간을 건너뛴다', () => {
  const original = createSession(start, true)
  const waiting = reload(original, at('08:30'))
  assert.equal(getTimerView(waiting, at('08:30')).phase, 'waiting')
  assert.equal(getTimerView(waiting, start).phase, 'running')

  const restored = reload(original, at('16:17'))
  const caughtUp = getTimerView(restored, at('16:17'))
  assert.equal(caughtUp.rows[caughtUp.index].id, 'science-prep')
  assert.equal(countdown(caughtUp.remainingMs), '13:00')
  assert.equal(getTimerView(reload(original, at('21:00')), at('21:00')).phase, 'complete')

  const paused = pauseSession(original, at('08:55'))
  const afterReload = getTimerView(reload(paused, at('16:17')), at('16:17'))
  assert.equal(afterReload.phase, 'paused')
  assert.equal(countdown(afterReload.remainingMs), '65:00')
  assert.equal(afterReload.pauseElapsedMs, 442 * MINUTE)
})

test('자정을 넘기는 시각을 날짜와 함께 표시하고 기기의 현지 시각으로 해석한다', () => {
  const late = at('23:30')
  const rows = buildSchedule(late, true)
  assert.equal(scheduleTime(rows[0].startAt, late), '23:30')
  assert.equal(scheduleTime(rows[0].endAt, late), '다음 날 00:50')
  assert.equal(scheduleTime(rows[16].startAt, late), '다음 날 08:25')
  assert.equal(scheduleTime(rows[16].endAt, late), '다음 날 08:55')
  assert.equal(parseStartAt(date, '08:40'), new Date(2026, 11, 9, 8, 40).getTime())
  assert.equal(parseStartAt('2028-02-29', '08:40'), new Date(2028, 1, 29, 8, 40).getTime())
  assert.equal(parseStartAt('2026-02-30', '08:40'), null)
  assert.equal(parseStartAt(date, '24:00'), null)
})

test('잘못된 저장 데이터는 안전한 기본값을 사용하고 유효한 설정은 복원한다', () => {
  const defaults = defaultData(start)
  assert.deepEqual(decodeData('{', start), defaults)
  assert.deepEqual(decodeData('{"version":0}', start), defaults)

  const session = createSession(start, false)
  const damaged = { ...session, paused: { segmentIndex: 99, startedAt: start } }
  assert.deepEqual(decodeData(JSON.stringify({ ...defaults, session: damaged }), start), defaults)
  assert.equal(decodeData(JSON.stringify({ ...defaults, session: { ...session, pauseMsBySegment: [-1] } }), start).session, null)

  const settings = { ...defaults.settings, includeLanguage: true, time: '23:30', sound: true, keepAwake: true }
  assert.deepEqual(decodeData(JSON.stringify({ ...defaults, settings, session }), start), { ...defaults, settings, session })
})
