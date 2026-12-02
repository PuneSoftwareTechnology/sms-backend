import express from "express";
import asyncHandler from "../utils/asyncHandler.js";
import validate from "../middlewares/validate.middleware.js";
import authMiddleware from "../middlewares/auth.middleware.js";
import authorizeRoles from "../middlewares/authorize.middleware.js";
import restrictIntern from "../middlewares/internAccess.middleware.js";
import enrollmentController from "../controllers/enrollment.controller.js";
import paymentController from "../controllers/payment.controller.js";
import testController from "../controllers/test.controller.js";
import studentController from "../controllers/student.controller.js";
import recruiterController from "../controllers/recruiter.controller.js";
import enquiryController from "../controllers/enquiry.controller.js";
import assigneeController from "../controllers/assignee.controller.js";
import reportController from "../controllers/report.controller.js";
import dashboardController from "../controllers/dashboard.controller.js";
import qrController from "../controllers/qr.controller.js";
import cvTemplateController from "../controllers/cvTemplate.controller.js";
import courseController from "../controllers/course.controller.js";
import trainerController from "../controllers/trainer.controller.js";
import { updateBatchEndDateSchema, updateEnrollmentSchema } from "../validators/enrollment.validator.js";
import { createPaymentSchema } from "../validators/payment.validator.js";
import { enrollmentEvaluationSchema } from "../validators/student.validator.js";
import {
  createTestSchema,
  updateTestSchema,
  createQuestionSchema,
  updateQuestionSchema,
} from "../validators/test.validator.js";
import { createRecruiterSchema, updateRecruiterSchema } from "../validators/recruiter.validator.js";
import {
  createEnquirySchema,
  updateEnquirySchema,
  enquiryFilterSchema,
  starEnquirySchema,
  assignEnquirySchema,
  sendBulkEmailSchema,
} from "../validators/enquiry.validator.js";
import {
  candidateFilterReportSchema,
  placementReportSchema,
  feeDueSchema,
  recruiterVisibilitySchema,
} from "../validators/report.validator.js";
import {
  updateTrainerPayoutSchema,
  trainerPayoutFilterSchema,
  trainerPaymentFiguresSchema,
} from "../validators/trainer.validator.js";
import { dashboardStatsSchema } from "../validators/dashboard.validator.js";
import { uploadTemplateSchema } from "../validators/cvTemplate.validator.js";
import upload, { docxUpload } from "../middlewares/upload.middleware.js";
import {
  uuidIdParamSchema,
  userIdParamSchema,
  enrollmentIdParamSchema,
  evaluationIdParamSchema,
  testStudentParamSchema,
} from "../validators/common.validator.js";

const router = express.Router();

// Interns share this router with admins but only reach an allow-listed subset
// of it — see internAccess.middleware.js.
router.use(
  authMiddleware,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "INTERN"),
  restrictIntern,
);

router.get(
  "/dashboard/stats",
  validate(dashboardStatsSchema),
  asyncHandler(dashboardController.getStats),
);

router.get("/enrollments", asyncHandler(enrollmentController.listEnrollments));
router.post(
  "/enrollments",
  asyncHandler(enrollmentController.createEnrollment),
);
router.get(
  "/enrollments/:enrollmentId",
  validate(enrollmentIdParamSchema),
  asyncHandler(enrollmentController.getEnrollmentById),
);
router.put(
  "/enrollments/:enrollmentId",
  validate(updateEnrollmentSchema),
  asyncHandler(enrollmentController.updateEnrollment),
);
router.delete(
  "/enrollments/:enrollmentId",
  validate(enrollmentIdParamSchema),
  asyncHandler(enrollmentController.deleteEnrollment),
);
router.put(
  "/enrollments/batches/:batch/end-date",
  validate(updateBatchEndDateSchema),
  asyncHandler(enrollmentController.updateBatchEndDate),
);

router.get(
  "/enrollments/:enrollmentId/installments/:installmentId/download-receipt",
  asyncHandler(enrollmentController.downloadReceipt),
);
router.post(
  "/enrollments/:enrollmentId/installments/:installmentId/send-receipt",
  asyncHandler(enrollmentController.sendReceipt),
);
router.post(
  "/enrollments/:enrollmentId/send-certificate",
  upload.single("certificate"),
  asyncHandler(enrollmentController.sendCertificate),
);

router.post(
  "/payments",
  validate(createPaymentSchema),
  asyncHandler(paymentController.createPayment),
);

// ─── Test Management ─────────────────────────────────────────
router.get("/tests", asyncHandler(testController.getAllTests));
router.post(
  "/tests",
  validate(createTestSchema),
  asyncHandler(testController.createTest),
);
router.get(
  "/tests/:id",
  validate(uuidIdParamSchema),
  asyncHandler(testController.getTestByIdForAdmin),
);
router.put(
  "/tests/:id",
  validate(updateTestSchema),
  asyncHandler(testController.updateTest),
);
router.post(
  "/tests/:id/toggle-active",
  validate(uuidIdParamSchema),
  asyncHandler(testController.togglePublish),
);
router.delete(
  "/tests/:id",
  validate(uuidIdParamSchema),
  asyncHandler(testController.deleteTest),
);
router.get(
  "/tests/:id/attempts",
  validate(uuidIdParamSchema),
  asyncHandler(testController.getTestAttempts),
);
router.post(
  "/tests/:testId/students/:studentId/reset-attempt",
  validate(testStudentParamSchema),
  asyncHandler(testController.resetAttempt),
);
router.post(
  "/tests/:id/questions",
  validate(createQuestionSchema),
  asyncHandler(testController.addQuestion),
);
router.put(
  "/questions/:id",
  validate(updateQuestionSchema),
  asyncHandler(testController.updateQuestion),
);
router.delete(
  "/questions/:id",
  validate(uuidIdParamSchema),
  asyncHandler(testController.deleteQuestion),
);

router.get(
  "/students/:userId/profile",
  validate(userIdParamSchema),
  asyncHandler(studentController.getStudentProfile),
);
router.patch(
  "/students/:id/approve",
  validate(uuidIdParamSchema),
  asyncHandler(studentController.approveStudent),
);
router.patch(
  "/students/:id/unapprove",
  validate(uuidIdParamSchema),
  asyncHandler(studentController.unapproveStudent),
);

router.put(
  "/evaluations/:evaluationId",
  validate(evaluationIdParamSchema),
  asyncHandler(studentController.updateCommunicationScore),
);
// Rate a course even if it has no evaluation yet (one is created)
router.put(
  "/enrollments/:enrollmentId/evaluation",
  validate(enrollmentEvaluationSchema),
  asyncHandler(studentController.updateEvaluationByEnrollment),
);

router.post(
  "/recruiters",
  validate(createRecruiterSchema),
  asyncHandler(recruiterController.createRecruiter),
);
router.get("/recruiters", asyncHandler(recruiterController.getAllRecruiters));
router.put(
  "/recruiters/:id",
  validate(updateRecruiterSchema),
  asyncHandler(recruiterController.updateRecruiter),
);
router.delete(
  "/recruiters/:id",
  validate(uuidIdParamSchema),
  asyncHandler(recruiterController.deleteRecruiter),
);
router.get("/recruiter-shortlist", asyncHandler(recruiterController.getAdminShortlist));

router.get(
  "/enquiries",
  validate(enquiryFilterSchema),
  asyncHandler(enquiryController.listEnquiries),
);
router.post(
  "/enquiries",
  validate(createEnquirySchema),
  asyncHandler(enquiryController.createEnquiry),
);
router.post(
  "/enquiries/send-email",
  validate(sendBulkEmailSchema),
  asyncHandler(enquiryController.sendBulkEmail),
);
router.put(
  "/enquiries/:id",
  validate(updateEnquirySchema),
  asyncHandler(enquiryController.updateEnquiry),
);
router.patch(
  "/enquiries/:id/star",
  validate(starEnquirySchema),
  asyncHandler(enquiryController.starEnquiry),
);
router.patch(
  "/enquiries/:id/assignee",
  validate(assignEnquirySchema),
  asyncHandler(enquiryController.assignEnquiry),
);
// People for the Assigned To dropdown. Super admins edit the list under
// /super-admin/assignees.
router.get("/assignees", asyncHandler(assigneeController.listAssignees));
router.delete(
  "/enquiries/:id",
  validate(uuidIdParamSchema),
  asyncHandler(enquiryController.deleteEnquiry),
);

router.get(
  "/reports/candidates",
  validate(candidateFilterReportSchema),
  asyncHandler(reportController.candidateFilter),
);
router.get(
  "/reports/candidates/:studentId/cv",
  asyncHandler(reportController.downloadSingleCv),
);
router.post(
  "/reports/candidates/download-cvs",
  asyncHandler(reportController.downloadBulkCvs),
);
router.post(
  "/reports/candidates/send-email",
  asyncHandler(reportController.sendBulkEmail),
);
router.post(
  "/reports/candidates/add-comment",
  asyncHandler(reportController.addBulkComment),
);
router.post(
  "/reports/candidates/recruiter-visibility",
  validate(recruiterVisibilitySchema),
  asyncHandler(reportController.setRecruiterVisibility),
);
router.put(
  "/reports/candidates/:enrollmentId/remark",
  asyncHandler(reportController.updateCandidateRemark),
);
router.get(
  "/reports/fee-dues",
  validate(feeDueSchema),
  asyncHandler(reportController.feeDue),
);
router.get(
  "/reports/enrollment-figures",
  asyncHandler(reportController.enrollmentFigures),
);
router.get(
  "/reports/enquiry-figures",
  asyncHandler(reportController.enquiryFigures),
);
router.get(
  "/reports/placement",
  validate(placementReportSchema),
  asyncHandler(reportController.placementReport),
);
router.put(
  "/reports/placement/:enrollmentId",
  asyncHandler(reportController.updatePlacementContact),
);
router.put(
  "/reports/placement/:enrollmentId/revert",
  asyncHandler(reportController.revertPlacementContact),
);

router.get("/qr-codes", asyncHandler(qrController.listQr));

router.get("/courses", asyncHandler(courseController.listCourses));

// ─── CV / Resume Templates ─────────────────────────────────────
router.get("/cv-templates", asyncHandler(cvTemplateController.listTemplates));
router.post(
  "/cv-templates",
  docxUpload.single("file"),
  validate(uploadTemplateSchema),
  asyncHandler(cvTemplateController.uploadTemplate),
);
router.delete(
  "/cv-templates/:id",
  validate(uuidIdParamSchema),
  asyncHandler(cvTemplateController.deleteTemplate),
);

// ─── Trainers ──────────────────────────────────────────────────
// Read-only: this is what populates the trainer dropdown on the enrollment
// form. Creating and editing trainers lives on the super-admin router.
router.get("/trainers", asyncHandler(trainerController.listTrainers));

// ─── Trainer payouts (what we owe trainers) ────────────────────
// Payment figures for trainers are super-admin only. Change the role list here
// to open the tracker up to admins.
router.get(
  "/trainer-payouts",
  authorizeRoles("SUPER_ADMIN"),
  validate(trainerPayoutFilterSchema),
  asyncHandler(trainerController.listTrainerPayouts),
);
router.patch(
  "/trainer-payouts/:enrollmentId",
  authorizeRoles("SUPER_ADMIN"),
  validate(updateTrainerPayoutSchema),
  asyncHandler(trainerController.updateTrainerPayout),
);
router.delete(
  "/trainer-payouts/:enrollmentId",
  authorizeRoles("SUPER_ADMIN"),
  validate(enrollmentIdParamSchema),
  asyncHandler(trainerController.clearTrainerPayout),
);
router.get(
  "/reports/trainer-payment-figures",
  authorizeRoles("SUPER_ADMIN"),
  validate(trainerPaymentFiguresSchema),
  asyncHandler(trainerController.getTrainerPaymentFigures),
);
router.get(
  "/trainers/:id/payouts",
  authorizeRoles("SUPER_ADMIN"),
  validate(uuidIdParamSchema),
  asyncHandler(trainerController.getTrainerDetail),
);

export default router;
