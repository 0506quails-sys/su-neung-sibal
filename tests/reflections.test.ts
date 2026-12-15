import assert from 'node:assert/strict'
import { test } from 'node:test'
import { completedSubjects, emptyFields, hasReflectionContent } from '../src/reflections.ts'
import { MINUTE } from '../src/schedule.ts'
import { decodeData, defaultData } from '../src/storage.ts'
import { createSession, getTimerView, pauseSession, resumeSession, startWarmup } from '../src/timer.ts'

const startAt = new Date(2026, 11, 11, 23, 30).getTime()
const session = {
  ...createSession(startAt, false),
  id: 'first',
  studyDate: '2026-12-11',
  startTime: '23:30',
}

test('only elapsed study segments are available for reflection', () => {
  const after = (minutes: number) => completedSubjects(session, getTimerView(session, startAt + minutes * MINUTE))
  const warmupTime = startAt - 30 * MINUTE
  const warming = startWarmup(session, warmupTime)
  assert.deepEqual(completedSubjects(warming, getTimerView(warming, warmupTime)), [])
  assert.deepEqual(after(-1), [])
  assert.deepEqual(after(79), [])

  const afterKorean = after(80)
  assert.deepEqual(afterKorean.map((subject) => subject.subject), ['국어'])
  assert.deepEqual(after(100), afterKorean)
  assert.deepEqual(after(110), afterKorean)
  assert.deepEqual(after(209), afterKorean)
  assert.deepEqual(after(210).map((subject) => subject.subject), ['국어', '수학'])
  assert.deepEqual(after(510).map((subject) => subject.subject), ['국어', '수학', '영어', '한국사', '통합사회', '통합과학'])
})

test('completion respects pause time and preserves the session date after midnight', () => {
  const paused = pauseSession(session, startAt + 70 * MINUTE)
  const now = startAt + 100 * MINUTE
  assert.deepEqual(completedSubjects(paused, getTimerView(paused, now)), [])

  const resumed = resumeSession(paused, now)
  const atCompletion = now + 10 * MINUTE
  const [subject] = completedSubjects(resumed, getTimerView(resumed, atCompletion))
  assert.equal(subject.completedAt, atCompletion)
  assert.equal(subject.studyDate, '2026-12-11')
  assert.equal(subject.sessionStartTime, '23:30')
  assert.equal(new Date(subject.completedAt).getDate(), 12)
})

test('multiple sessions on the same date have distinct keys for the same subject', () => {
  const other = { ...session, id: 'second' }
  const now = startAt + 80 * MINUTE
  const [firstSubject] = completedSubjects(session, getTimerView(session, now))
  const [otherSubject] = completedSubjects(other, getTimerView(other, now))

  assert.equal(firstSubject.studyDate, otherSubject.studyDate)
  assert.equal(firstSubject.segmentId, otherSubject.segmentId)
  assert.notEqual(firstSubject.id, otherSubject.id)
})

test('a single field counts as a reflection and keeps its original text', () => {
  const fields = emptyFields()
  assert.equal(hasReflectionContent(fields), false)
  fields.learned = '  \n'
  assert.equal(hasReflectionContent(fields), false)
  fields.nextAction = '첫 줄\n둘째 줄  '
  assert.equal(hasReflectionContent(fields), true)
  assert.equal(fields.nextAction, '첫 줄\n둘째 줄  ')
  assert.equal(emptyFields().nextAction, '')
})

test('legacy timers keep their pause and settings and acquire a stable local identity', () => {
  const early = new Date(2026, 11, 11, 0, 10).getTime()
  const paused = pauseSession(createSession(early, true, true), early + 10 * MINUTE)
  const { startAt, includeLanguage, pauseMsBySegment } = paused
  const settings = { ...defaultData(early).settings, includeLanguage: true, sound: true }
  const saved = JSON.stringify({
    version: 1, settings,
    session: { startAt, includeLanguage, pauseMsBySegment, paused: paused.paused },
  })
  const afterMidnight = early + 24 * 60 * MINUTE
  const decoded = decodeData(saved, afterMidnight)
  assert.deepEqual(decoded.settings, { ...settings, date: '2026-12-11' })
  assert.equal(decoded.session?.studyDate, '2026-12-11')
  assert.equal(decoded.session?.startTime, '00:10')
  assert.deepEqual(decoded.session?.paused, { ...paused.paused, segmentIndex: paused.paused!.segmentIndex + 1 })
  assert.equal(decoded.session?.id, decodeData(saved, afterMidnight).session?.id)
  assert.deepEqual(decoded, decodeData(JSON.stringify(decoded), afterMidnight))
  assert.notEqual(createSession(early, true).id, createSession(early, true).id)
})
