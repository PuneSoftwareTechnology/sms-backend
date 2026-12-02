import studentService from '../services/student.service.js';
import { ok } from '../utils/apiResponse.js';

async function signup(req, res) {
  const user = await studentService.signup(req.validated.body);
  return ok(res, user, 'Student registered successfully', 201);
}

async function updateMyProfile(req, res) {
  const profile = await studentService.updateProfile(req.user.id, req.validated.body);
  return ok(res, profile, 'Profile updated');
}

async function getMyProfile(req, res) {
  const profile = await studentService.getMyFullProfile(req.user.id);
  return ok(res, profile, 'Profile fetched');
}

async function getStudentProfile(req, res) {
  // Admins rate courses from this profile, so they get every enrolled course
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role);
  const profile = await studentService.getMyFullProfile(req.params.userId, {
    includeUnratedCourses: isAdmin,
  });
  return ok(res, profile, 'Profile fetched');
}

async function approveStudent(req, res) {
  const student = await studentService.approveStudent(req.params.id);
  return ok(res, student, 'Student approved');
}

async function unapproveStudent(req, res) {
  const student = await studentService.unapproveStudent(req.params.id);
  return ok(res, student, 'Student approval revoked');
}

async function uploadProfilePhoto(req, res) {
  const profile = await studentService.uploadProfilePhoto(req.user.id, req.file);
  return ok(res, profile, 'Profile photo updated');
}

async function uploadProject(req, res) {
  const submission = await studentService.uploadProject(req.user.id, req.file);
  return ok(res, submission, 'Project uploaded', 201);
}

async function uploadCv(req, res) {
  const cv = await studentService.uploadCv(req.user.id, req.file);
  return ok(res, cv, 'CV uploaded', 201);
}

async function updateCommunicationScore(req, res) {
  const { communicationScore, technicalScore, scopeForImprovement, trainerRemark } = req.body;
  const updated = await studentService.updateEvaluation(
    req.params.evaluationId,
    { communicationScore, technicalScore, scopeForImprovement, trainerRemark },
  );
  return ok(res, updated, 'Evaluation updated');
}

/** Admin rating of a course; creates the evaluation if the course has none. */
async function updateEvaluationByEnrollment(req, res) {
  const saved = await studentService.updateEvaluationByEnrollment(
    req.validated.params.enrollmentId,
    req.validated.body,
  );
  return ok(res, saved, 'Evaluation updated');
}

async function deleteProject(req, res) {
  const result = await studentService.deleteProject(req.user.id, req.params.projectId);
  return ok(res, result, 'Project deleted');
}

async function uploadCertificate(req, res) {
  const result = await studentService.uploadCertificate(req.user.id, req.file);
  return ok(res, result, 'Certificate uploaded', 201);
}

async function getUploadUrl(req, res) {
  const result = await studentService.getUploadUrl(req.user.id, req.validated.body);
  return ok(res, result, 'Upload URL generated');
}

async function confirmUpload(req, res) {
  const result = await studentService.confirmUpload(req.user.id, req.validated.body);
  return ok(res, result, 'Upload confirmed');
}

export {
  signup,
  updateMyProfile,
  getMyProfile,
  getStudentProfile,
  approveStudent,
  unapproveStudent,
  uploadProfilePhoto,
  uploadProject,
  deleteProject,
  uploadCv,
  uploadCertificate,
  updateCommunicationScore,
  updateEvaluationByEnrollment,
  getUploadUrl,
  confirmUpload,
};

export default {
  signup,
  updateMyProfile,
  getMyProfile,
  getStudentProfile,
  approveStudent,
  unapproveStudent,
  uploadProfilePhoto,
  uploadProject,
  deleteProject,
  uploadCv,
  uploadCertificate,
  updateCommunicationScore,
  updateEvaluationByEnrollment,
  getUploadUrl,
  confirmUpload,
};
