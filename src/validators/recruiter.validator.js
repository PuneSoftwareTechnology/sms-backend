import { z } from "zod";

const studentIdParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ studentId: z.string().uuid() }),
  query: z.object({}).optional(),
});

const shortlistParamSchema = z.object({
  body: z.object({ course: z.string().min(2) }),
  params: z.object({ studentId: z.string().uuid() }),
  query: z.object({}).optional(),
});

const shortlistSchema = z.object({
  body: z.object({ studentId: z.string().uuid(), course: z.string().min(2) }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const downloadSchema = z.object({
  body: z.object({ studentId: z.string().uuid() }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const createRecruiterSchema = z.object({
  body: z.object({
    name: z.string().min(2),
    phone: z.string().min(10),
    email: z.string().email(),
    password: z.string().min(6),
    companyName: z.string().optional(),
    designation: z.string().optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const candidateFilterQuerySchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    city: z.string().optional(),
    area: z.string().optional(),
    course: z.string().optional(),
    courseStatus: z.enum(['IN_PROGRESS', 'COMPLETED']).optional(),
    minExperience: z.string().optional(),
    maxExperience: z.string().optional(),
    minTechnicalScore: z.string().optional(),
    minCommunicationScore: z.string().optional(),
    maxCtc: z.string().optional(),
    maxNoticeDays: z.string().optional(),
    cvStatus: z.enum(['PRESENT', 'MISSING']).optional(),
    shortlistedOnly: z.enum(['true', 'false']).optional(),
    page: z.string().optional(),
    limit: z.string().optional(),
  }),
});

const bulkShortlistSchema = z.object({
  body: z.object({
    items: z.array(z.object({
      studentId: z.string().uuid(),
      course: z.string().min(2),
    })).min(1).max(50),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const removeShortlistSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ studentId: z.string().uuid() }),
  // Without a course every shortlist entry for the student is removed
  query: z.object({ course: z.string().min(2).optional() }).optional(),
});

const bulkRemoveShortlistSchema = z.object({
  body: z.object({
    // Exact (student, course) entries
    items: z.array(z.object({
      studentId: z.string().uuid(),
      course: z.string().min(2),
    })).min(1).max(50).optional(),
    // Older clients: every entry for these students
    studentIds: z.array(z.string().uuid()).min(1).max(50).optional(),
  }).refine((b) => b.items?.length || b.studentIds?.length, {
    message: "items or studentIds is required",
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const sendEmailSchema = z.object({
  body: z.object({
    subject: z.string().min(1).max(200),
    body: z.string().min(1).max(5000),
  }),
  params: z.object({ studentId: z.string().uuid() }),
  query: z.object({}).optional(),
});

const bulkSendEmailSchema = z.object({
  body: z.object({
    studentIds: z.array(z.string().uuid()).min(1).max(50),
    subject: z.string().min(1).max(200),
    body: z.string().min(1).max(5000),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const updateRecruiterSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    phone: z.string().min(10).optional(),
    email: z.string().email().optional(),
    companyName: z.string().optional(),
    designation: z.string().optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export {
  studentIdParamSchema,
  shortlistParamSchema,
  shortlistSchema,
  downloadSchema,
  createRecruiterSchema,
  updateRecruiterSchema,
  candidateFilterQuerySchema,
  bulkShortlistSchema,
  bulkRemoveShortlistSchema,
  removeShortlistSchema,
  sendEmailSchema,
  bulkSendEmailSchema,
};
export default {
  studentIdParamSchema,
  shortlistParamSchema,
  shortlistSchema,
  downloadSchema,
  createRecruiterSchema,
  updateRecruiterSchema,
  candidateFilterQuerySchema,
  bulkShortlistSchema,
  bulkRemoveShortlistSchema,
  removeShortlistSchema,
  sendEmailSchema,
  bulkSendEmailSchema,
};
