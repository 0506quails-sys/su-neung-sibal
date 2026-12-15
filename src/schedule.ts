export const MINUTE = 60_000

export type SegmentKind = 'study' | 'break' | 'lunch' | 'prep' | 'transition'

export interface Segment {
  id: string
  name: string
  kind: SegmentKind
  minutes: number
}

export const KOREAN_PREP: Segment = { id: 'korean-prep', name: '국어 준비', kind: 'prep', minutes: 10 }

const standardSchedule: readonly Segment[] = [
  { id: 'korean', name: '국어', kind: 'study', minutes: 80 },
  { id: 'morning-break', name: '휴식', kind: 'break', minutes: 20 },
  { id: 'math-prep', name: '수학 준비', kind: 'prep', minutes: 10 },
  { id: 'math', name: '수학', kind: 'study', minutes: 100 },
  { id: 'lunch', name: '점심', kind: 'lunch', minutes: 50 },
  { id: 'english-prep', name: '영어 준비', kind: 'prep', minutes: 10 },
  { id: 'english', name: '영어', kind: 'study', minutes: 70 },
  { id: 'afternoon-break', name: '휴식', kind: 'break', minutes: 20 },
  { id: 'history-prep', name: '한국사 준비', kind: 'prep', minutes: 10 },
  { id: 'history', name: '한국사', kind: 'study', minutes: 30 },
  { id: 'social-prep', name: '통합사회 전환·준비', kind: 'transition', minutes: 15 },
  { id: 'social', name: '통합사회', kind: 'study', minutes: 40 },
  { id: 'science-prep', name: '통합과학 전환·준비', kind: 'transition', minutes: 15 },
  { id: 'science', name: '통합과학', kind: 'study', minutes: 40 },
]

const extendedSchedule: readonly Segment[] = [
  ...standardSchedule,
  { id: 'late-break', name: '휴식', kind: 'break', minutes: 15 },
  { id: 'language-prep', name: '제2외국어·한문 준비', kind: 'prep', minutes: 10 },
  { id: 'language', name: '제2외국어·한문', kind: 'study', minutes: 30 },
]

const standardWithKoreanPrep: readonly Segment[] = [KOREAN_PREP, ...standardSchedule]
const extendedWithKoreanPrep: readonly Segment[] = [KOREAN_PREP, ...extendedSchedule]

export const kindLabels: Record<SegmentKind, string> = {
  study: '공부',
  break: '휴식',
  lunch: '점심',
  prep: '준비',
  transition: '전환·준비',
}

export function getSegments(includeLanguage: boolean, skipKoreanPrep = false): readonly Segment[] {
  if (skipKoreanPrep) return includeLanguage ? extendedSchedule : standardSchedule
  return includeLanguage ? extendedWithKoreanPrep : standardWithKoreanPrep
}
