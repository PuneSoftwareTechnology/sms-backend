import { z } from 'zod';

const candidateFilterReportSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    city: z.string().optional(),
    course: z.string().optional(),
    batch: z.string().optional(),
    minExperience: z.string().optional(),
    maxExperience: z.string().optional(),
    minTechnicalRating: z.string().optional(),
    minCommunicationRating: z.string().optional(),
    courseStatus: z.enum(['IN_PROGRESS', 'COMPLETED']).optional(),
    hrPortal: z.enum(['INCLUDED', 'EXCLUDED']).optional(),
    cvStatus: z.enum(['PRESENT', 'MISSING']).optional(),
    page: z.string().optional(),
    limit: z.string().optional(),
  }),
});

const placementReportSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    fromDate: z.string().optional(),
    toDate: z.string().optional(),
    course: z.string().optional(),
    status: z.string().optional(),
    courseStatus: z.enum(['IN_PROGRESS', 'COMPLETED']).optional(),
    hrPortal: z.enum(['INCLUDED', 'EXCLUDED']).optional(),
    cvStatus: z.enum(['PRESENT', 'MISSING']).optional(),
  }),
});

const feeDueSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({ days: z.string().optional() }),
});

// reason = null puts the students back on the recruiter portal
const recruiterVisibilitySchema = z.object({
  body: z.object({
    studentIds: z.array(z.string().uuid()).min(1).max(500),
    reason: z.enum(['NOT_READY', 'PLACED', 'NOT_LOOKING', 'NOT_RESPONDING', 'OTHER']).nullable(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export { candidateFilterReportSchema, placementReportSchema, feeDueSchema, recruiterVisibilitySchema };
export default { candidateFilterReportSchema, placementReportSchema, feeDueSchema, recruiterVisibilitySchema };
