import * as z from 'zod/v4';

// Upstream data is read leniently: unknown fields are dropped and almost everything is optional,
// because sponsors leave fields out and the API can add new ones. Our own output is strict.
const text = z.string().optional();
const texts = z.array(z.string()).optional();
const date = z.object({ date: text, type: text }).optional();
const outcomes = z.array(z.object({ measure: text, timeFrame: text, description: text })).optional();

const protocolSection = z.object({
  identificationModule: z.object({
    nctId: z.string(),
    nctIdAliases: texts,
    briefTitle: text,
    officialTitle: text,
    acronym: text,
  }),
  statusModule: z
    .object({
      overallStatus: text,
      whyStopped: text,
      startDateStruct: date,
      primaryCompletionDateStruct: date,
      completionDateStruct: date,
      lastUpdatePostDateStruct: date,
    })
    .optional(),
  sponsorCollaboratorsModule: z
    .object({
      leadSponsor: z.object({ name: text, class: text }).optional(),
      collaborators: z.array(z.object({ name: text })).optional(),
    })
    .optional(),
  descriptionModule: z.object({ briefSummary: text }).optional(),
  conditionsModule: z.object({ conditions: texts }).optional(),
  designModule: z
    .object({
      studyType: text,
      phases: texts,
      designInfo: z
        .object({
          allocation: text,
          interventionModel: text,
          observationalModel: text,
          primaryPurpose: text,
          maskingInfo: z.object({ masking: text }).optional(),
        })
        .optional(),
      enrollmentInfo: z.object({ count: z.number().optional(), type: text }).optional(),
    })
    .optional(),
  armsInterventionsModule: z
    .object({
      armGroups: z
        .array(z.object({ label: text, type: text, description: text, interventionNames: texts }))
        .optional(),
      interventions: z.array(z.object({ type: text, name: text, description: text })).optional(),
    })
    .optional(),
  outcomesModule: z.object({ primaryOutcomes: outcomes, secondaryOutcomes: outcomes }).optional(),
  eligibilityModule: z
    .object({
      eligibilityCriteria: text,
      healthyVolunteers: z.boolean().optional(),
      sex: text,
      genderBased: z.boolean().optional(),
      genderDescription: text,
      minimumAge: text,
      maximumAge: text,
    })
    .optional(),
  contactsLocationsModule: z
    .object({
      locations: z
        .array(z.object({ facility: text, status: text, city: text, state: text, country: text }))
        .optional(),
    })
    .optional(),
});

// The API's name for the date on which ClinicalTrials.gov processed the data.
const derivedSection = z.object({ miscInfoModule: z.object({ versionHolder: text }).optional() }).optional();

export const studySchema = z.object({ protocolSection, derivedSection, hasResults: z.boolean().optional() });
export type Study = z.infer<typeof studySchema>;

export const studyPageSchema = z.object({
  totalCount: z.number().optional(),
  nextPageToken: z.string().optional(),
  studies: z.array(studySchema),
});

/** Parts of a study that can be requested. Contact names, phones and emails are never fetched. */
export const STUDY_FIELDS = {
  summary: [
    'NCTId',
    'NCTIdAlias',
    'BriefTitle',
    'Acronym',
    'OverallStatus',
    'StartDate',
    'PrimaryCompletionDate',
    'LastUpdatePostDate',
    'LeadSponsorName',
    'Condition',
    'StudyType',
    'Phase',
    'EnrollmentInfo',
    'InterventionType',
    'InterventionName',
    'VersionHolder',
  ],
  overview: [
    'OfficialTitle',
    'WhyStopped',
    'CompletionDate',
    'LeadSponsorClass',
    'CollaboratorName',
    'BriefSummary',
    'DesignInfo',
    'HasResults',
  ],
  arms: ['ArmGroup', 'Intervention'],
  primary_outcomes: ['PrimaryOutcome'],
  outcomes: ['PrimaryOutcome', 'SecondaryOutcome'],
  eligibility: ['HealthyVolunteers', 'Sex', 'GenderBased', 'GenderDescription', 'MinimumAge', 'MaximumAge'],
  criteria: ['EligibilityCriteria'],
  countries: ['LocationCountry'],
  sites: ['LocationFacility', 'LocationStatus', 'LocationCity', 'LocationState', 'LocationCountry'],
} as const;

export type StudyPart = keyof typeof STUDY_FIELDS;

export function fieldList(parts: readonly StudyPart[]): string {
  return [...new Set(parts.flatMap((part) => STUDY_FIELDS[part]))].join(',');
}
