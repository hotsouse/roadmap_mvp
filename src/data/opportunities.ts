import type { Opportunity } from '../lib/matching'

// These are deliberately transparent demo records, not claims of current eligibility.
// Replace them with records checked against official provider pages before public launch.
export const opportunities: Opportunity[] = [
  {
    id: 'demo-germany', name: 'Germany — Scholarship research shortlist', organization: 'Official provider to be selected',
    country: 'Germany', degrees: ["Master's", 'PhD'], fields: ['All fields'], citizenships: ['All nationalities'],
    funding: ['Full scholarship', 'Tuition waiver', 'Living expenses'], language: 'English',
    languageRequirement: 'Needs confirmation on the official program page', deadline: null, intake: '2027',
    officialUrl: 'https://www.daad.de/en/', verification: 'Demo record', lastChecked: null,
    summary: 'A research starting point for identifying funded graduate programs and the relevant official scholarship provider. This is not a specific scholarship offer.',
    documents: ['CV', 'Academic transcripts', 'Motivation letter']
  },
  {
    id: 'demo-korea', name: 'South Korea — Graduate scholarship research shortlist', organization: 'Official provider to be selected',
    country: 'South Korea', degrees: ["Master's", 'PhD'], fields: ['All fields'], citizenships: ['All nationalities'],
    funding: ['Full scholarship', 'Living expenses'], language: 'English',
    languageRequirement: 'Program-specific; confirm accepted tests and minimum scores', deadline: null, intake: '2027',
    officialUrl: 'https://www.studyinkorea.go.kr/', verification: 'Demo record', lastChecked: null,
    summary: 'A research starting point for official graduate scholarship information. Confirm the specific scholarship, eligible citizenships, funding, and annual schedule.',
    documents: ['CV', 'Academic transcripts', 'Motivation letter', 'Recommendation letters']
  },
  {
    id: 'demo-europe', name: 'Europe — Joint master’s program research shortlist', organization: 'Official program/provider to be selected',
    country: 'Multiple countries', degrees: ["Master's"], fields: ['All fields'], citizenships: ['All nationalities'],
    funding: ['Full scholarship', 'Partial scholarship', 'Living expenses'], language: 'English',
    languageRequirement: 'Varies by consortium and program', deadline: null, intake: '2027',
    officialUrl: 'https://erasmus-plus.ec.europa.eu/', verification: 'Demo record', lastChecked: null,
    summary: 'A discovery entry for researching joint master’s programs. Funding and eligibility are program-specific and must be verified individually.',
    documents: ['CV', 'Academic transcripts', 'Motivation letter']
  }
]
