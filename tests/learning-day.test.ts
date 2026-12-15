import assert from 'node:assert/strict'
import { test } from 'node:test'
import { learningDate, nextLearningDayChange } from '../src/learning-day.ts'
import { applySettingsPatch, decodeData, defaultData, reconcileLearningDate } from '../src/storage.ts'
import { createSession, getTimerView, pauseSession, startWarmup } from '../src/timer.ts'

const previousEvening = new Date(2026, 11, 31, 23, 30).getTime()
const beforeCutoff = new Date(2027, 0, 1, 1, 59, 59, 999).getTime()
const cutoff = new Date(2027, 0, 1, 2).getTime()

test('the automatic date changes at exactly 02:00 local time across months and years', () => {
  assert.equal(learningDate(previousEvening), '2026-12-31')
  assert.equal(defaultData(beforeCutoff).settings.date, '2026-12-31')
  assert.equal(defaultData(cutoff).settings.date, '2027-01-01')
  assert.equal(nextLearningDayChange(previousEvening), cutoff)
  assert.equal(nextLearningDayChange(beforeCutoff), cutoff)
  assert.equal(nextLearningDayChange(cutoff), new Date(2027, 0, 2, 2).getTime())
})

test('a manual date survives reopening and changing other settings up to the next cutoff', () => {
  const initial = applySettingsPatch(defaultData(previousEvening), { date: '2027-01-15' }, previousEvening)
  const changed = applySettingsPatch(initial, { time: '11:20', includeLanguage: true, sound: true, keepAwake: true }, beforeCutoff)
  assert.equal(changed.manualDateUntil, cutoff)

  const saved = JSON.stringify(changed)
  const reopened = decodeData(saved, beforeCutoff)
  assert.deepEqual(reopened, changed)
  assert.strictEqual(reconcileLearningDate(reopened, beforeCutoff), reopened)
  assert.deepEqual(decodeData(saved, cutoff), {
    ...changed, settings: { ...changed.settings, date: '2027-01-01' }, manualDateUntil: null,
  })
  assert.deepEqual(reconcileLearningDate(reopened, cutoff), decodeData(saved, cutoff))
})

test('legacy dates without manual provenance refresh while other settings persist', () => {
  const stored = {
    version: 1,
    settings: { date: '2026-12-12', time: '08:25', includeLanguage: true, sound: true, keepAwake: true },
    session: null,
  }
  const decoded = decodeData(JSON.stringify(stored), cutoff)
  assert.deepEqual(decoded.settings, { ...stored.settings, date: '2027-01-01' })
  assert.equal(decoded.manualDateUntil, null)
  assert.equal(decoded.version, stored.version)
})

test('rollover changes the draft date without disturbing a scheduled, warmup, active or paused session', () => {
  const morning = createSession(new Date(2027, 0, 1, 8, 40).getTime(), true)
  const warmup = startWarmup(morning, previousEvening)
  const priorDay = createSession(previousEvening, false)
  const paused = pauseSession(priorDay, previousEvening + 5 * 60_000)

  for (const [session, phase] of [[morning, 'waiting'], [warmup, 'warmup'], [priorDay, 'running'], [paused, 'paused']] as const) {
    const initial = { ...defaultData(previousEvening), session }
    const after = reconcileLearningDate(initial, cutoff)
    assert.equal(after.settings.date, '2027-01-01')
    assert.strictEqual(after.session, session)
    assert.deepEqual(decodeData(JSON.stringify(initial), cutoff).session, session)
    assert.equal(getTimerView(session, cutoff).phase, phase)
    assert.equal(reconcileLearningDate({ ...initial, session: null }, cutoff).settings.date, '2027-01-01')
  }
})

test('02:00 boundaries use calendar time through daylight saving changes', () => {
  const originalTimezone = process.env.TZ
  try {
    process.env.TZ = 'America/New_York'
    const springEve = new Date(2027, 2, 13, 2).getTime()
    const springBoundary = new Date(2027, 2, 14, 3).getTime()
    assert.equal(nextLearningDayChange(springEve), springBoundary)
    assert.equal(learningDate(springBoundary - 1), '2027-03-13')
    assert.equal(learningDate(springBoundary), '2027-03-14')
    assert.equal(nextLearningDayChange(springBoundary), new Date(2027, 2, 15, 2).getTime())

    process.env.TZ = 'Europe/Berlin'
    const fallBoundary = Date.parse('2027-10-31T02:00:00+02:00')
    const repeatedHour = Date.parse('2027-10-31T02:00:00+01:00')
    assert.equal(nextLearningDayChange(fallBoundary - 1), fallBoundary)
    assert.equal(learningDate(fallBoundary - 1), '2027-10-30')
    assert.equal(learningDate(fallBoundary), '2027-10-31')
    assert.equal(learningDate(repeatedHour), '2027-10-31')
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimezone
  }
})
