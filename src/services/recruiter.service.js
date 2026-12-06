import bcrypt from "bcryptjs";
import ApiError from "../utils/apiError.js";
import pool from "../config/db.js";
import recruiterRepository from "../repositories/recruiter.repository.js";
import enrollmentRepository from "../repositories/enrollment.repository.js";
import userRepository from "../repositories/user.repository.js";
import studentRepository from "../repositories/student.repository.js";
import studentService from "./student.service.js";
import emailService from "./email.service.js";
import s3Service from "../utils/s3.service.js";

const MAX_DOWNLOADS = 100;

/**
 * Recruiters can still hold a removed student's ID from an open page or an old
 * shortlist, so every by-ID action checks the student hasn't been taken off
 * the portal. 404 so the response doesn't reveal the student exists.
 */
async function assertVisibleToRecruiters(studentId) {
  const hidden = await recruiterRepository.findHiddenStudentIds([studentId]);
  if (hidden.length) {
    throw new ApiError(404, "Candidate is no longer available");
  }
}

async function withoutHiddenStudents(studentIds) {
  const hidden = new Set(await recruiterRepository.findHiddenStudentIds(studentIds));
  return studentIds.filter((id) => !hidden.has(id));
}

// The only profile fields a recruiter sees. The student's full profile also
// holds fee payments, the institute's bank / QR details and the CV link (which
// must go through downloadCv), so it is never passed on as is.
const RECRUITER_PROFILE_FIELDS = [
  "id", "userId", "name", "email", "phone", "city", "area", "profilePhoto",
  "graduation", "graduationYear", "postGraduation", "pgYear", "certifications",
  "employmentStatus", "lastWorkedYear", "itExperienceYears", "itExperienceMonths",
  "nonItExperienceYears", "nonItExperienceMonths", "currentCtc", "noticePeriodDays",
  "course", "batch",
];

async function getCandidateProfile(studentId) {
  await assertVisibleToRecruiters(studentId);
  const profile = await studentService.getMyFullProfile(studentId);
  return Object.fromEntries(
    RECRUITER_PROFILE_FIELDS.filter((key) => key in profile).map((key) => [key, profile[key]]),
  );
}

async function filterCandidates(filters, recruiterId) {
  const [paginated, courses, cities, areas, experienceYears] = await Promise.all([
    recruiterRepository.findCandidates(filters, recruiterId),
    // In Progress students are listed too, so offer every course
    enrollmentRepository.getDistinctCourses(),
    recruiterRepository.getDistinctCities(),
    recruiterRepository.getDistinctAreas(),
    recruiterRepository.getDistinctExperienceYears(),
  ]);

  // Never send the CV link in the list: it would let a recruiter open every
  // CV without going through downloadCv (no limit, no log, no student email).
  const items = paginated.items.map(({ cvUrl, ...item }) => ({ ...item, hasCv: Boolean(cvUrl) }));
  const resolvedItems = await s3Service.resolvePresignedUrlsInArray(items, ['projectUrl']);
  return { ...paginated, items: resolvedItems, courses, cities, areas, experienceYears };
}

async function downloadCv(recruiterId, studentId) {
  const [totalDownloads, alreadyDownloaded] = await Promise.all([
    recruiterRepository.countRecruiterDownloads(recruiterId),
    recruiterRepository.hasDownloaded(recruiterId, studentId),
  ]);
  // A CV this recruiter already opened can always be opened again, for free
  if (!alreadyDownloaded && totalDownloads >= MAX_DOWNLOADS) {
    throw new ApiError(403, "Download limit reached");
  }

  await assertVisibleToRecruiters(studentId);

  const cv = await studentRepository.findCvByStudentId(studentId);
  if (!cv || !cv.file_url) {
    throw new ApiError(404, "CV not found for this student");
  }

  await recruiterRepository.insertDownloadLog(recruiterId, studentId);

  const signedUrl = await s3Service.getSignedDownloadUrl(cv.file_url, 300);

  // Tell the student once, not on every re-download
  if (!alreadyDownloaded) {
    await emailService.sendCvDownloadNotification({ recruiterId, studentId }).catch(console.error);
  }

  const used = alreadyDownloaded ? totalDownloads : totalDownloads + 1;
  return {
    signedUrl,
    used,
    limit: MAX_DOWNLOADS,
    remaining: Math.max(MAX_DOWNLOADS - used, 0),
  };
}

async function getDownloadCount(recruiterId) {
  const used = await recruiterRepository.countRecruiterDownloads(recruiterId);
  return {
    used,
    limit: MAX_DOWNLOADS,
    remaining: Math.max(MAX_DOWNLOADS - used, 0),
  };
}

async function shortlistCandidate(payload) {
  await assertVisibleToRecruiters(payload.studentId);

  const exists = await recruiterRepository.shortlistExists(payload);
  if (exists) {
    throw new ApiError(409, "Candidate already shortlisted for this course");
  }

  const row = await recruiterRepository.insertShortlist(payload);
  await emailService.sendShortlistNotification(payload)
    .catch((err) => console.error('[Email] Shortlist notification failed:', err.message));
  return row;
}

async function removeShortlist(recruiterId, studentId, course) {
  const removed = await recruiterRepository.removeShortlist(recruiterId, studentId, course);
  if (!removed) {
    throw new ApiError(404, "Shortlist entry not found");
  }
  return removed;
}

async function getRecruiterShortlist(recruiterId, filters = {}) {
  return recruiterRepository.getRecruiterShortlist(recruiterId, filters);
}

async function getAdminRecruiterShortlist(filters = {}) {
  return recruiterRepository.getAdminRecruiterShortlist(filters);
}

/** `items` (student + course) removes exact entries; `studentIds` is for older clients. */
async function bulkRemoveShortlist(recruiterId, { items, studentIds }) {
  const removed = items?.length
    ? await recruiterRepository.bulkRemoveShortlistItems(recruiterId, items)
    : await recruiterRepository.bulkRemoveShortlist(recruiterId, studentIds);
  return { removed };
}

async function bulkShortlist(recruiterId, requestedItems) {
  const visibleIds = new Set(
    await withoutHiddenStudents(requestedItems.map((item) => item.studentId)),
  );
  const items = requestedItems.filter((item) => visibleIds.has(item.studentId));
  const shortlisted = await recruiterRepository.bulkInsertShortlists(recruiterId, items);

  // Send shortlist notifications in the background (fire-and-forget)
  for (const item of items) {
    emailService
      .sendShortlistNotification({ recruiterId, studentId: item.studentId, course: item.course })
      .catch((err) => console.error(`[Email] Bulk shortlist notification failed for ${item.studentId}:`, err.message));
  }

  return { shortlisted, skipped: requestedItems.length - shortlisted };
}

async function createRecruiter(payload) {
  // 1. Check if user already exists in users table (by email or phone)
  const existingByEmail = await userRepository.findByEmail(payload.email);
  if (existingByEmail) {
    throw new ApiError(400, "User with this email already exists");
  }

  if (payload.phone) {
    const { rows } = await pool.query("SELECT id FROM users WHERE phone = $1", [
      payload.phone,
    ]);
    if (rows.length > 0) {
      throw new ApiError(400, "User with this phone already exists");
    }
  }

  const passwordHash = await bcrypt.hash(payload.password, 10);
  return recruiterRepository.createRecruiter({
    name: payload.name,
    phone: payload.phone,
    email: payload.email,
    passwordHash,
    companyName: payload.companyName,
    designation: payload.designation,
  });
}

async function updateRecruiter(id, payload) {
  const existing = await recruiterRepository.findById(id);
  if (!existing) {
    throw new ApiError(404, "Recruiter not found");
  }

  if (payload.email && payload.email !== existing.email) {
    const existingByEmail = await userRepository.findByEmail(payload.email);
    if (existingByEmail) {
      throw new ApiError(400, "User with this email already exists");
    }
  }

  if (payload.phone && payload.phone !== existing.phone) {
    const { rows } = await pool.query(
      "SELECT id FROM users WHERE phone = $1 AND id != $2",
      [payload.phone, id],
    );
    if (rows.length > 0) {
      throw new ApiError(400, "User with this phone already exists");
    }
  }

  return recruiterRepository.updateRecruiter(id, payload);
}

async function deleteRecruiter(id) {
  const deleted = await recruiterRepository.deleteRecruiter(id);
  if (!deleted) {
    throw new ApiError(404, "Recruiter not found");
  }
  return deleted;
}

async function getAllRecruiters(filters = {}) {
  return recruiterRepository.listAllRecruiters(filters);
}

async function sendEmailToStudent(recruiterId, studentId, subject, body) {
  await assertVisibleToRecruiters(studentId);
  const student = await userRepository.findById(studentId);
  if (!student || !student.email) {
    throw new ApiError(404, "Student not found");
  }

  const { sendBulkCustomEmail } = await import('./email.service.js');
  await sendBulkCustomEmail({
    recipients: [{ name: student.name, email: student.email }],
    subject,
    body,
  });

  return { sent: true };
}

async function sendBulkEmailToStudents(recruiterId, studentIds, subject, body) {
  const recipients = [];
  for (const id of await withoutHiddenStudents(studentIds)) {
    const student = await userRepository.findById(id);
    if (student?.email) {
      recipients.push({ name: student.name, email: student.email });
    }
  }
  if (recipients.length === 0) {
    throw new ApiError(404, "No valid recipients found");
  }
  const { sendBulkCustomEmail } = await import('./email.service.js');
  const result = await sendBulkCustomEmail({ recipients, subject, body });
  return { ...result, total: recipients.length };
}

export {
  filterCandidates,
  getCandidateProfile,
  downloadCv,
  getDownloadCount,
  shortlistCandidate,
  bulkShortlist,
  removeShortlist,
  bulkRemoveShortlist,
  getRecruiterShortlist,
  getAdminRecruiterShortlist,
  createRecruiter,
  updateRecruiter,
  deleteRecruiter,
  getAllRecruiters,
  sendEmailToStudent,
  sendBulkEmailToStudents,
};

export default {
  filterCandidates,
  getCandidateProfile,
  downloadCv,
  getDownloadCount,
  shortlistCandidate,
  bulkShortlist,
  removeShortlist,
  bulkRemoveShortlist,
  getRecruiterShortlist,
  getAdminRecruiterShortlist,
  createRecruiter,
  updateRecruiter,
  deleteRecruiter,
  getAllRecruiters,
  sendEmailToStudent,
  sendBulkEmailToStudents,
};
