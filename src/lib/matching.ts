import { createLocaleTools, labels, profileComparisonValue } from './i18n'
import type { Translate } from './i18n'

export type StudentProfile = {
  citizenship: string
  currentDegree: string
  intendedDegree: string
  field: string
  destinations: string[]
  language: string
  gpa: string
  gpaScale: string
  englishTest: string
  englishScore: string
  funding: string[]
  intake: string
}
export type Opportunity = {
  id: string
  name: string
  organization: string
  country: string
  degrees: string[]
  fields: string[]
  citizenships: string[]
  funding: string[]
  language: string
  languageRequirement: string
  deadline: string | null
  intake: string
  officialUrl: string
  verification: 'Needs verification' | 'Verified' | 'Expired' | 'Demo record'
  lastChecked: string | null
  summary: string
  documents: string[]
}
export type MatchResult = {
  opportunity: Opportunity
  met: string[]
  missing: string[]
  notMet: string[]
  reasons: string[]
}

const english = createLocaleTools('en')

export function matchOpportunity(
  profile: StudentProfile,
  opportunity: Opportunity,
  t: Translate = english.t,
  list = english.list,
): MatchResult {
  const localizedList = (values: string[]) => list(values.map(value => labels(t, value)))
  const met: string[] = []
  const missing: string[] = []
  const notMet: string[] = []
  const reasons: string[] = []
  const degree = profile.intendedDegree.trim().toLowerCase()
  if (!degree) missing.push(t('match_degree_missing'))
  else if (opportunity.degrees.some(x => x.toLowerCase() === degree)) {
    met.push(t('match_degree', { value: labels(t, profile.intendedDegree) }))
    reasons.push(t('match_degree_reason'))
  } else notMet.push(t('match_degree_mismatch', { value: localizedList(opportunity.degrees) }))

  if (!profile.field.trim()) missing.push(t('match_field_missing'))
  else if (opportunity.fields.includes('All fields') || opportunity.fields.some(x => profileComparisonValue(x) === profileComparisonValue(profile.field))) {
    met.push(t('match_field', { value: labels(t, profile.field) }))
    reasons.push(t('match_field_reason'))
  } else notMet.push(t('match_field_mismatch', { value: localizedList(opportunity.fields) }))

  if (!profile.citizenship.trim()) missing.push(t('match_citizenship_missing'))
  else if (opportunity.citizenships.includes('All nationalities') || opportunity.citizenships.some(x => profileComparisonValue(x) === profileComparisonValue(profile.citizenship))) {
    met.push(t('match_citizenship', { value: labels(t, profile.citizenship) }))
    reasons.push(t('match_citizenship_reason'))
  } else notMet.push(t('match_citizenship_mismatch'))

  if (!profile.destinations.length) missing.push(t('match_destination_missing'))
  else if (profile.destinations.includes(opportunity.country)) {
    met.push(t('match_destination', { value: labels(t, opportunity.country) }))
    reasons.push(t('match_destination_reason'))
  }

  if (!profile.funding.length) missing.push(t('match_funding_missing'))
  else if (opportunity.funding.some(x => profile.funding.includes(x))) {
    met.push(t('match_funding'))
    reasons.push(t('match_funding_reason'))
  } else notMet.push(t('match_funding_mismatch', { value: localizedList(opportunity.funding) }))

  if (!profile.language.trim()) missing.push(t('match_language_missing'))
  else if (profile.language.toLowerCase() === opportunity.language.toLowerCase()) {
    met.push(t('match_language', { value: labels(t, opportunity.language) }))
    reasons.push(t('match_language_reason'))
  } else missing.push(t('match_language_check', { value: labels(t, opportunity.language) }))

  if (!profile.gpa.trim()) missing.push(t('match_gpa_missing'))
  else missing.push(t('match_gpa_check'))
  if (!profile.englishTest.trim() || profile.englishTest === 'Not taken') missing.push(t('match_test_missing'))
  else missing.push(t('match_test_check'))

  if (opportunity.verification !== 'Verified') missing.push(t('match_official_check'))
  if (!opportunity.deadline) missing.push(t('match_deadline_check'))
  return { opportunity, met, missing, notMet, reasons }
}

export const defaultProfile: StudentProfile = {
  citizenship: 'Kazakhstan', currentDegree: "Bachelor's", intendedDegree: "Master's",
  field: 'Software Engineering', destinations: ['Germany', 'South Korea'],
  language: 'English', gpa: '', gpaScale: '4.0', englishTest: 'IELTS',
  englishScore: '', funding: ['Full scholarship', 'Living expenses'], intake: '2027'
}
