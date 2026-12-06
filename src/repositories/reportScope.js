/**
 * Shared rules for the four placement-side reports — Candidate Report,
 * Placement Report, the recruiter portal and the Recruiter Shortlist report.
 * Every approved enrollment that isn't a dropout appears in all four, with its
 * Course Status (In Progress / Completed). Expects the enrollment aliased `e`.
 */

/** Enrollments that belong in the reports: approved, not deleted, not dropped out. */
const REPORTABLE_ENROLLMENT = `(
  e.deleted = FALSE
  AND e.enrollment_status = 'APPROVED'
  AND e.completion_status <> 'DROPOUT'
)`;

/**
 * Course Status filter. "In Progress" is anything not Completed (the DB value
 * is ACTIVE; dropouts are already excluded by REPORTABLE_ENROLLMENT).
 * Returns a SQL condition, or null for "all".
 */
function courseStatusCondition(courseStatus) {
  if (courseStatus === 'COMPLETED') return "e.completion_status = 'COMPLETED'";
  if (courseStatus === 'IN_PROGRESS') return "e.completion_status <> 'COMPLETED'";
  return null;
}

/**
 * CV Status filter: PRESENT = the student has uploaded a CV, MISSING = not yet.
 * Expects the student's users row aliased `u`. Returns a SQL condition, or null.
 */
function cvStatusCondition(cvStatus) {
  const hasCv = 'EXISTS (SELECT 1 FROM cvs WHERE cvs.student_id = u.id)';
  if (cvStatus === 'PRESENT') return hasCv;
  if (cvStatus === 'MISSING') return `NOT ${hasCv}`;
  return null;
}

/**
 * Technical score as a percentage. An admin-entered score (evaluations
 * .technical_score, out of 10) wins; otherwise it's the student's test marks.
 * Expects `ev` (evaluations) and `ts` (marks_scored / total_marks) aliases.
 */
const TECHNICAL_SCORE_PCT = `(
  CASE
    WHEN COALESCE(ev.technical_score, 0) > 0 THEN ev.technical_score * 10
    WHEN COALESCE(ts.total_marks, 0) > 0 THEN (ts.marks_scored::numeric / ts.total_marks) * 100
    ELSE 0
  END
)`;

/** These reports return every row — the pages paginate and search in the browser. */
function allRowsResult(rows) {
  return { items: rows, total: rows.length, page: 1, totalPages: 1 };
}

export {
  REPORTABLE_ENROLLMENT,
  courseStatusCondition,
  cvStatusCondition,
  TECHNICAL_SCORE_PCT,
  allRowsResult,
};
