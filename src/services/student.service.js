import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import ApiError from "../utils/apiError.js";
import userRepository from "../repositories/user.repository.js";
import studentRepository from "../repositories/student.repository.js";
import enrollmentRepository from "../repositories/enrollment.repository.js";
import paymentRepository from "../repositories/payment.repository.js";
import s3Service from "../utils/s3.service.js";
import cvTemplateService from "./cvTemplate.service.js";
import env from "../config/env.js";

async function resolveProfileUrls(profile) {
  return s3Service.resolvePresignedUrls(profile, ['profilePhoto']);
}

async function signup(payload) {
  // 1. Check if a user with this email was pre-enrolled by admin
  const existingUser = await userRepository.findByEmail(payload.email);

  if (!existingUser) {
    throw new ApiError(
      400,
      "You are not enrolled. Please contact admin to enroll first.",
    );
  }

  // 2. Verify this user has an enrollment record
  const enrollment = await enrollmentRepository.findByEmail(payload.email);
  if (!enrollment) {
    throw new ApiError(
      400,
      "No enrollment found for this email. Please contact admin.",
    );
  }

  // 3. Check enrollment is approved
  if (enrollment.enrollment_status !== "APPROVED") {
    throw new ApiError(
      403,
      "Your enrollment is not yet approved. Please contact admin for approval.",
    );
  }

  // 5. Activate: update password
  const passwordHash = await bcrypt.hash(payload.password, 10);
  await userRepository.updatePasswordHash(existingUser.id, passwordHash);

  return existingUser;
}

async function updateProfile(userId, payload) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Update name/phone in users table if provided
    if (payload.name || payload.phone) {
      const userFields = [];
      const userValues = [];
      if (payload.name) {
        userValues.push(payload.name);
        userFields.push(`name = $${userValues.length}`);
      }
      if (payload.phone) {
        userValues.push(payload.phone);
        userFields.push(`phone = $${userValues.length}`);
      }
      userValues.push(userId);
      await client.query(
        `UPDATE users SET ${userFields.join(", ")}, updated_at = NOW() WHERE id = $${userValues.length}`,
        userValues,
      );
    }

    // Update student_profiles table
    const profile = await studentRepository.updateProfile(
      userId,
      payload,
      client,
    );
    if (!profile) {
      throw new ApiError(404, "Student profile not found");
    }

    await client.query("COMMIT");

    // Return the full combined profile with resolved URLs
    const fullProfile = await studentRepository.findFullProfile(userId, client);
    return resolveProfileUrls(fullProfile);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function uploadProfilePhoto(studentId, file) {
  if (!file) {
    throw new ApiError(400, "Profile photo is required");
  }

  const oldPhotoKey = await studentRepository.findProfilePhotoKey(studentId);

  const key = `${studentId}/profile-photo/${Date.now()}_${file.originalname}`;
  await s3Service.uploadBuffer(file.buffer, key, file.mimetype);

  const updated = await studentRepository.updatePhotoUrl(studentId, key);
  if (!updated) {
    throw new ApiError(404, "Student profile not found");
  }

  if (oldPhotoKey) {
    await s3Service.deleteObject(oldPhotoKey);
  }

  const fullProfile = await studentRepository.findFullProfile(studentId);
  return resolveProfileUrls(fullProfile);
}

async function getProfile(userId, currentUser) {
  if (currentUser.role === "STUDENT" && currentUser.id !== userId) {
    throw new ApiError(403, "Forbidden");
  }

  const profile = await studentRepository.findFullProfile(userId);
  if (!profile) {
    throw new ApiError(404, "Profile not found");
  }

  return resolveProfileUrls(profile);
}

async function approveStudent(studentId) {
  const approved = await userRepository.approveStudent(studentId);
  if (!approved) {
    throw new ApiError(404, "Student not found");
  }
  return approved;
}

async function unapproveStudent(studentId) {
  const result = await userRepository.unapproveStudent(studentId);
  if (!result) {
    throw new ApiError(404, "Student not found");
  }
  return result;
}

async function uploadProject(studentId, file) {
  if (!file) {
    throw new ApiError(400, "Project file is required");
  }

  const key = `${studentId}/projects/${Date.now()}_${file.originalname}`;
  await s3Service.uploadBuffer(file.buffer, key, file.mimetype);
  return studentRepository.createProjectSubmission(studentId, key);
}

async function uploadCv(studentId, file) {
  if (!file) {
    throw new ApiError(400, "CV file is required");
  }

  const existingCv = await studentRepository.findCvByStudentId(studentId);

  const key = `${studentId}/cvs/${Date.now()}_${file.originalname}`;
  await s3Service.uploadBuffer(file.buffer, key, file.mimetype);

  const cv = await studentRepository.upsertCv(studentId, key);

  if (existingCv && existingCv.file_url && existingCv.file_url !== key) {
    await s3Service.deleteObject(existingCv.file_url);
  }

  return cv;
}

/**
 * `includeUnratedCourses`: list every enrolled course under evaluations, not
 * only rated ones — for the admin Evaluation dialog, so any course can be rated.
 */
async function getMyFullProfile(studentId, { includeUnratedCourses = false } = {}) {
  const profile = await studentRepository.findFullProfile(studentId);
  if (!profile) {
    throw new ApiError(404, "Profile not found");
  }

  const enrollment = await enrollmentRepository.findByStudentId(studentId);

  // Fetch payment data, QR code, CV, evaluations, and project submission in parallel
  const [qrResult, payments, cv, evaluations, projectSubmissions, testScores] = await Promise.all([
    pool.query(
      "SELECT image_url, bank_name, branch, upi_id, account_number, ifsc_code FROM qr_codes WHERE is_active = true LIMIT 1",
    ),
    enrollment
      ? paymentRepository.findByEnrollmentId(enrollment.id)
      : Promise.resolve([]),
    studentRepository.findCvByStudentId(studentId),
    studentRepository.findEvaluationsByStudentId(studentId, {
      includeUnrated: includeUnratedCourses,
    }),
    studentRepository.findProjectSubmissionsByStudentId(studentId),
    studentRepository.findTestScoresByStudentId(studentId),
  ]);

  // Group individual test scores by course and attach to evaluations
  const testScoresByCourse = {};
  for (const ts of testScores) {
    if (!testScoresByCourse[ts.course]) testScoresByCourse[ts.course] = [];
    testScoresByCourse[ts.course].push({
      testId: ts.testId,
      testName: ts.testName,
      score: ts.score,
      totalMarks: ts.totalMarks,
      submittedAt: ts.submittedAt,
      attemptCount: ts.attemptCount,
    });
  }
  for (const ev of evaluations) {
    ev.testScores = testScoresByCourse[ev.courseName] || [];
  }

  const activeQr = qrResult.rows[0] || null;

  // Resolve profile photo presigned URL
  const resolvedProfile = await resolveProfileUrls(profile);

  // Resolve certificate presigned URLs inside certifications JSON.
  // IMPORTANT: preserve the raw S3 key in `certificate` and expose the signed URL
  // as a sibling `certificateDisplayUrl`. Overwriting `certificate` with the URL
  // caused edits to round-trip a 1000+ char URL back into the DB, which later
  // triggered an S3 KeyTooLongError on re-signing.
  if (resolvedProfile.certifications?.length) {
    resolvedProfile.certifications = await Promise.all(
      resolvedProfile.certifications.map(async (cert) => {
        const c = typeof cert === 'string' ? { name: cert } : { ...cert };
        if (!c.certificate) return c;
        // Self-heal rows corrupted by the prior bug: if the stored value is a URL,
        // recover the S3 key from its path (the portion before '?').
        const stored = String(c.certificate);
        const isUrl = /^https?:\/\//i.test(stored);
        let key = stored;
        if (isUrl) {
          try {
            const u = new URL(stored);
            key = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
            // Strip leading bucket segment if path-style URL (bucket/key)
            if (env.s3Bucket && key.startsWith(`${env.s3Bucket}/`)) {
              key = key.slice(env.s3Bucket.length + 1);
            }
          } catch {
            key = stored;
          }
        }
        c.certificate = key;
        c.certificateDisplayUrl = await s3Service.resolvePresignedUrl(key);
        return c;
      }),
    );
  }

  // Resolve CV presigned URL
  const cvUrl = cv?.file_url ? await s3Service.resolvePresignedUrl(cv.file_url) : null;

  // Resolve project submission presigned URLs
  const resolvedProjects = await Promise.all(
    projectSubmissions.map(async (ps) => {
      // Extract original filename from S3 key: {studentId}/projects/{timestamp}_{originalname}
      const keyParts = ps.fileUrl.split("/").pop() || "";
      const underscoreIdx = keyParts.indexOf("_");
      const originalFilename =
        underscoreIdx !== -1 ? keyParts.substring(underscoreIdx + 1) : keyParts;
      return {
        id: ps.id,
        url: await s3Service.resolvePresignedUrl(ps.fileUrl),
        originalFilename,
        createdAt: ps.createdAt,
      };
    }),
  );

  // Resolve QR code image presigned URL
  const qrImageUrl = activeQr?.image_url ? await s3Service.resolvePresignedUrl(activeQr.image_url) : "";

  // Build payment summary
  let paymentSummary = null;
  if (enrollment) {
    const paymentsByInstallment = {};
    for (const p of payments) {
      paymentsByInstallment[p.installment_number] = p;
    }

    const getInstallment = (num) => {
      const pmtRow = paymentsByInstallment[num];
      const enrollAmt = enrollment[`installment${num}_amount`];
      const enrollDate = enrollment[`installment${num}_date`];
      const enrollMode = enrollment[`installment${num}_mode`];

      const amount = pmtRow
        ? Number(pmtRow.amount)
        : enrollAmt
          ? Number(enrollAmt)
          : undefined;
      const date = pmtRow ? pmtRow.payment_date : enrollDate || undefined;
      const mode = enrollMode || undefined;

      return { amount, date, mode };
    };

    const inst1 = getInstallment(1);
    const inst2 = getInstallment(2);
    const inst3 = getInstallment(3);

    const paid =
      (inst1.amount || 0) + (inst2.amount || 0) + (inst3.amount || 0);

    paymentSummary = {
      total_fee: Number(enrollment.total_fee || 0),
      paid_amount: paid,
      pending_amount: enrollment.completion_status === 'DROPOUT' ? 0 : Number(enrollment.total_fee || 0) - paid,
      qr_code_url: qrImageUrl,
      qr_bank_name: activeQr?.bank_name || "",
      qr_upi_id: activeQr?.upi_id || "",
      qr_account_number: activeQr?.account_number || "",
      qr_ifsc_code: activeQr?.ifsc_code || "",
      installment1_amount: inst1.amount,
      installment1_date: inst1.date,
      installment1_mode: inst1.mode,
      installment2_amount: inst2.amount,
      installment2_date: inst2.date,
      installment2_mode: inst2.mode,
      installment3_amount: inst3.amount,
      installment3_date: inst3.date,
      installment3_mode: inst3.mode,
    };
  }

  return {
    ...resolvedProfile,
    payments: paymentSummary,
    evaluations,
    projectSubmissions: resolvedProjects,
    cvTemplates: enrollment
      ? await cvTemplateService.listByCourses([enrollment.course])
      : [],
    cv: cv ? { url: cvUrl } : null,
  };
}

async function updateCommunicationScore(evaluationId, communicationScore) {
  return updateEvaluation(evaluationId, { communicationScore });
}

function assertValidScores(data) {
  if (data.communicationScore !== undefined) {
    if (data.communicationScore < 0 || data.communicationScore > 10) {
      throw new ApiError(400, "Communication score must be between 0 and 10");
    }
  }
  if (data.technicalScore !== undefined) {
    if (typeof data.technicalScore !== "number" || data.technicalScore < 0 || data.technicalScore > 10) {
      throw new ApiError(400, "Technical score must be between 0 and 10");
    }
  }
}

async function updateEvaluation(evaluationId, data) {
  assertValidScores(data);
  const updated = await studentRepository.updateEvaluation(evaluationId, data);
  if (!updated) {
    throw new ApiError(404, "Evaluation not found");
  }
  return updated;
}

/** Same as updateEvaluation, but creates the course's evaluation if missing. */
async function updateEvaluationByEnrollment(enrollmentId, data) {
  assertValidScores(data);
  const saved = await studentRepository.upsertEvaluationByEnrollment(enrollmentId, data);
  if (!saved) {
    throw new ApiError(404, "Enrollment not found");
  }
  return saved;
}

async function getUploadUrl(studentId, { type, filename, contentType }) {
  const key = `${studentId}/${type}/${Date.now()}_${filename}`;
  const url = await s3Service.getSignedUploadUrl(key, contentType);
  return { url, key };
}

async function confirmUpload(studentId, { type, key }) {
  if (!key.startsWith(`${studentId}/`)) {
    throw new ApiError(403, "Key does not belong to this student");
  }

  switch (type) {
    case 'profile-photo': {
      const oldPhotoKey = await studentRepository.findProfilePhotoKey(studentId);
      const updated = await studentRepository.updatePhotoUrl(studentId, key);
      if (!updated) throw new ApiError(404, "Student profile not found");
      if (oldPhotoKey && oldPhotoKey !== key) {
        await s3Service.deleteObject(oldPhotoKey);
      }
      const fullProfile = await studentRepository.findFullProfile(studentId);
      return resolveProfileUrls(fullProfile);
    }
    case 'cv': {
      const existingCv = await studentRepository.findCvByStudentId(studentId);
      const cv = await studentRepository.upsertCv(studentId, key);
      if (existingCv && existingCv.file_url && existingCv.file_url !== key) {
        await s3Service.deleteObject(existingCv.file_url);
      }
      return cv;
    }
    case 'project':
      return studentRepository.createProjectSubmission(studentId, key);
    case 'certificate':
      return { url: key };
    default:
      throw new ApiError(400, "Unknown upload type");
  }
}

async function deleteProject(studentId, projectId) {
  const deleted = await studentRepository.deleteProjectSubmission(projectId, studentId);
  if (!deleted) {
    throw new ApiError(404, "Project not found");
  }
  // Clean up from S3
  if (deleted.fileUrl) {
    await s3Service.deleteObject(deleted.fileUrl).catch(() => {});
  }
  return { message: "Project deleted" };
}

async function uploadCertificate(studentId, file) {
  if (!file) {
    throw new ApiError(400, "Certificate file is required");
  }

  const key = `${studentId}/certificates/${Date.now()}_${file.originalname}`;
  await s3Service.uploadBuffer(file.buffer, key, file.mimetype);
  const signedUrl = await s3Service.getSignedDownloadUrl(key);
  return { url: signedUrl, key };
}

export {
  signup,
  updateProfile,
  uploadProfilePhoto,
  getProfile,
  getMyFullProfile,
  approveStudent,
  uploadProject,
  deleteProject,
  uploadCv,
  uploadCertificate,
  updateCommunicationScore,
  updateEvaluation,
  updateEvaluationByEnrollment,
  getUploadUrl,
  confirmUpload,
};

export default {
  signup,
  updateProfile,
  uploadProfilePhoto,
  getProfile,
  getMyFullProfile,
  approveStudent,
  unapproveStudent,
  uploadProject,
  deleteProject,
  uploadCv,
  uploadCertificate,
  updateCommunicationScore,
  updateEvaluation,
  updateEvaluationByEnrollment,
  getUploadUrl,
  confirmUpload,
};
