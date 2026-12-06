import { z } from 'zod';

/** Notice period choices, in days (0 = immediate). Mirrors the FE dropdown. */
export const NOTICE_PERIOD_DAYS = [0, 15, 30, 60, 90];

const signupSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(6),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const updateProfileSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    phone: z.string().min(10).max(10).optional(),
    city: z.string().optional(),
    area: z.string().optional(),
    graduation: z.string().optional(),
    graduationYear: z.coerce.number().min(1980).max(2030).optional().nullable(),
    postGraduation: z.string().optional(),
    pgYear: z.coerce.number().min(1980).max(2030).optional().nullable(),
    employmentStatus: z.string().optional(),
    lastWorkedYear: z.coerce.number().min(1980).max(2030).optional().nullable(),
    itExperienceYears: z.coerce.number().min(0).optional(),
    itExperienceMonths: z.coerce.number().min(0).max(11).optional(),
    nonItExperienceYears: z.coerce.number().min(0).optional(),
    nonItExperienceMonths: z.coerce.number().min(0).max(11).optional(),
    // Working students only: CTC in lakhs per annum, notice period in days
    currentCtc: z.coerce.number().min(0).max(999).optional().nullable(),
    noticePeriodDays: z.coerce.number().int()
      .refine((v) => NOTICE_PERIOD_DAYS.includes(v), { message: 'Invalid notice period' })
      .optional().nullable(),
    certifications: z.array(z.object({
      name: z.string().min(1),
      // S3 key only — never a URL. S3 enforces 1024 chars; we cap below that and
      // reject anything resembling a URL so a resolved link can't round-trip back in.
      certificate: z.string().max(512).refine(
        (v) => !/^https?:\/\//i.test(v),
        { message: 'certificate must be an S3 key, not a URL' },
      ).optional(),
    })).optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const uploadUrlSchema = z.object({
  body: z.object({
    type: z.enum(['profile-photo', 'cv', 'project', 'certificate']),
    filename: z.string().min(1).max(255),
    contentType: z.string().min(1).max(100),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const uploadConfirmSchema = z.object({
  body: z.object({
    type: z.enum(['profile-photo', 'cv', 'project', 'certificate']),
    key: z.string().min(1),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

// Admin rating of one course (enrollment); scores are out of 10
const enrollmentEvaluationSchema = z.object({
  body: z.object({
    technicalScore: z.number().min(0).max(10).optional(),
    communicationScore: z.number().min(0).max(10).optional(),
    scopeForImprovement: z.string().max(5000).optional(),
    trainerRemark: z.string().max(5000).optional(),
  }).refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'Nothing to update',
  }),
  params: z.object({ enrollmentId: z.string().uuid() }),
  query: z.object({}).optional(),
});

export { signupSchema, updateProfileSchema, uploadUrlSchema, uploadConfirmSchema, enrollmentEvaluationSchema };
export default { signupSchema, updateProfileSchema, uploadUrlSchema, uploadConfirmSchema, enrollmentEvaluationSchema };
