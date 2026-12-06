import pool from '../config/db.js';
import { parsePagination, paginatedResult } from '../validators/common.validator.js';
import { UNASSIGNED } from './enquiry.repository.js';
import {
  REPORTABLE_ENROLLMENT,
  courseStatusCondition,
  cvStatusCondition,
  TECHNICAL_SCORE_PCT,
  allRowsResult,
} from './reportScope.js';

/**
 * HR (recruiter) portal filter. INCLUDED mirrors the extra rules in
 * recruiter.repository findCandidates: login approved and not excluded.
 * Expects `u` (users) and `sp` (student_profiles).
 */
function hrPortalCondition(value) {
  if (value === 'INCLUDED') {
    return 'u.is_approved = true AND sp.recruiter_hidden_reason IS NULL';
  }
  if (value === 'EXCLUDED') return 'sp.recruiter_hidden_reason IS NOT NULL';
  return null;
}

async function candidateFilterReport(filters = {}, client = pool) {
  const values = [];
  const conditions = ["u.role = 'STUDENT'", REPORTABLE_ENROLLMENT];
  const courseStatus = courseStatusCondition(filters.courseStatus);
  if (courseStatus) conditions.push(courseStatus);

  if (filters.city && filters.city !== 'ALL') {
    values.push(filters.city);
    conditions.push(`sp.city = $${values.length}`);
  }
  if (filters.course && filters.course !== 'ALL') {
    values.push(filters.course);
    conditions.push(`e.course = $${values.length}`);
  }
  if (filters.batch) {
    values.push(filters.batch);
    conditions.push(`e.batch = $${values.length}`);
  }
  if (filters.minExperience) {
    values.push(Number(filters.minExperience));
    conditions.push(`COALESCE(sp.it_exp_years, 0) >= $${values.length}`);
  }
  if (filters.maxExperience) {
    values.push(Number(filters.maxExperience));
    conditions.push(`COALESCE(sp.it_exp_years, 0) <= $${values.length}`);
  }
  if (filters.minTechnicalRating) {
    // The filter is a rating out of 10 (the page's input is 1–10)
    values.push(Number(filters.minTechnicalRating) * 10);
    conditions.push(`${TECHNICAL_SCORE_PCT} >= $${values.length}`);
  }
  if (filters.minCommunicationRating) {
    values.push(Number(filters.minCommunicationRating));
    conditions.push(`COALESCE(ev.communication_score, 0) >= $${values.length}`);
  }
  const hrPortal = hrPortalCondition(filters.hrPortal);
  if (hrPortal) conditions.push(hrPortal);
  const cvStatus = cvStatusCondition(filters.cvStatus);
  if (cvStatus) conditions.push(cvStatus);

  // No LIMIT: the page lists every candidate and paginates in the browser.
  const { rows } = await client.query(
    `
      SELECT
        u.id,
        u.name,
        u.phone,
        e.course,
        e.id                                         AS "enrollmentId",
        e.completion_status                          AS "completionStatus",
        -- Only a completed course has a meaningful end date
        CASE WHEN e.completion_status = 'COMPLETED' THEN e.end_date END AS "courseEndDate",
        sp.city,
        sp.area,
        COALESCE(sp.it_exp_years, 0)::int           AS "itExperienceYears",
        COALESCE(ts.marks_scored, 0)::int            AS "technicalMarksScored",
        COALESCE(ts.total_marks, 0)::int             AS "technicalTotalMarks",
        COALESCE(ev.technical_score, 0)::numeric     AS "technicalScore",
        COALESCE(ev.communication_score, 0)::numeric AS "communicationScore",
        COALESCE(ev.trainer_remark, cc.comment)      AS "remarks",
        cv.file_url                                  AS "cvUrl",
        u.is_approved                                AS "isApproved",
        sp.recruiter_hidden_reason                   AS "recruiterHiddenReason",
        sp.recruiter_hidden_at                       AS "recruiterHiddenAt"
      FROM users u
      JOIN student_profiles sp ON u.id = sp.user_id
      JOIN enrollments e ON u.id = e.student_id AND e.deleted = FALSE
      LEFT JOIN evaluations ev ON ev.enrollment_id = e.id
      LEFT JOIN cvs cv ON u.id = cv.student_id
      LEFT JOIN LATERAL (
        SELECT comment FROM candidate_comments WHERE student_id = u.id ORDER BY created_at DESC LIMIT 1
      ) cc ON true
      LEFT JOIN (
        SELECT a.user_id, t.course,
               SUM(a.score)::int       AS marks_scored,
               SUM(a.total_marks)::int AS total_marks
        FROM attempts a
        JOIN tests t ON a.test_id = t.id
        WHERE a.status IN ('submitted', 'expired') AND a.reset_at IS NULL
        GROUP BY a.user_id, t.course
      ) ts ON ts.user_id = u.id AND ts.course = e.course
      WHERE ${conditions.join(' AND ')}
      ORDER BY u.name ASC
    `,
    values,
  );

  return allRowsResult(rows);
}

/**
 * Takes students off the recruiter portal (reason = PLACED | NOT_LOOKING | ...)
 * or, with reason = null, puts them back. Returns how many students changed.
 */
async function setRecruiterVisibility(studentIds, reason, changedBy, client = pool) {
  const { rowCount } = await client.query(
    `
      UPDATE student_profiles
      SET recruiter_hidden_reason = $2::varchar,
          recruiter_hidden_at     = CASE WHEN $2::varchar IS NULL THEN NULL ELSE NOW() END,
          recruiter_hidden_by     = CASE WHEN $2::varchar IS NULL THEN NULL ELSE $3::uuid END,
          updated_at              = NOW()
      WHERE user_id = ANY($1::uuid[])
    `,
    [studentIds, reason, changedBy],
  );
  return rowCount;
}

async function addBulkComment(studentIds, comment, addedBy, client = pool) {
  const values = studentIds.flatMap((id) => [id, comment, addedBy]);
  const placeholders = studentIds.map((_, i) => {
    const base = i * 3;
    return `($${base + 1}, $${base + 2}, $${base + 3})`;
  }).join(', ');

  await client.query(
    `INSERT INTO candidate_comments (student_id, comment, added_by) VALUES ${placeholders}`,
    values,
  );
}

async function updateCandidateRemark(enrollmentId, studentId, remark, client = pool) {
  // Try update first, insert if no evaluation exists
  const { rowCount, rows } = await client.query(
    `UPDATE evaluations SET trainer_remark = $1 WHERE enrollment_id = $2 RETURNING trainer_remark AS "remarks"`,
    [remark, enrollmentId],
  );
  if (rowCount > 0) return rows[0];

  const result = await client.query(
    `INSERT INTO evaluations (enrollment_id, student_id, trainer_remark) VALUES ($1, $2, $3) RETURNING trainer_remark AS "remarks"`,
    [enrollmentId, studentId, remark],
  );
  return result.rows[0];
}

async function getCvsByStudentIds(studentIds, client = pool) {
  if (!studentIds.length) return [];
  const { rows } = await client.query(
    `
      SELECT cv.student_id AS "studentId", cv.file_url AS "fileUrl", u.name, e.course
      FROM cvs cv
      JOIN users u ON cv.student_id = u.id
      LEFT JOIN enrollments e ON cv.student_id = e.student_id AND e.deleted = FALSE
      WHERE cv.student_id = ANY($1::uuid[])
    `,
    [studentIds],
  );
  return rows;
}

async function getCvKeysByStudentIds(studentIds, client = pool) {
  if (!studentIds.length) return [];
  const { rows } = await client.query(
    `
      SELECT DISTINCT ON (cv.student_id) cv.file_url AS "fileKey", u.name, e.course
      FROM cvs cv
      JOIN users u ON cv.student_id = u.id
      LEFT JOIN enrollments e ON cv.student_id = e.student_id AND e.deleted = FALSE
      WHERE cv.student_id = ANY($1::uuid[])
      ORDER BY cv.student_id, e.start_date DESC
    `,
    [studentIds],
  );
  return rows;
}

async function getStudentEmails(studentIds, client = pool) {
  if (!studentIds.length) return [];
  const { rows } = await client.query(
    `SELECT id, name, email FROM users WHERE id = ANY($1::uuid[])`,
    [studentIds],
  );
  return rows;
}

async function feeDueReport(filters = {}, client = pool) {
  const { page, limit, offset } = parsePagination(filters);

  const feeCondition = `e.deleted = FALSE
        AND (e.total_fee - COALESCE(e.installment1_amount, 0) - COALESCE(e.installment2_amount, 0) - COALESCE(e.installment3_amount, 0)) > 0`;

  const countResult = await client.query(
    `SELECT COUNT(*)::int AS total FROM enrollments e WHERE ${feeCondition}`,
  );
  const total = countResult.rows[0].total;

  const { rows } = await client.query(
    `
      SELECT
        e.id            AS "id",
        u.name          AS "name",
        e.institute     AS "institute",
        e.course        AS "course",
        e.batch         AS "batch",
        e.trainer       AS "trainer",
        e.completion_status AS "completionStatus",
        u.phone         AS "phone",
        e.total_fee     AS "totalFee",
        (COALESCE(e.installment1_amount, 0) + COALESCE(e.installment2_amount, 0) + COALESCE(e.installment3_amount, 0))::numeric AS "paidAmount",
        CASE WHEN e.completion_status = 'DROPOUT' THEN 0
             ELSE (e.total_fee - COALESCE(e.installment1_amount, 0) - COALESCE(e.installment2_amount, 0) - COALESCE(e.installment3_amount, 0))::numeric
        END AS "pendingAmount",
        COALESCE(
          CURRENT_DATE - GREATEST(e.installment1_date, e.installment2_date, e.installment3_date),
          CURRENT_DATE - e.start_date::date
        )::int AS "daysSinceLastPayment"
      FROM enrollments e
      JOIN users u ON e.student_id = u.id
      WHERE ${feeCondition}
      ORDER BY "pendingAmount" DESC
      LIMIT $1 OFFSET $2
    `,
    [limit, offset],
  );
  return paginatedResult(rows, total, page, limit);
}

async function enrollmentFigures(filters = {}, client = pool) {
  const values = [];
  const conditions = ['e.start_date IS NOT NULL', 'e.deleted = FALSE'];

  if (filters.institute) {
    values.push(filters.institute);
    conditions.push(`e.institute = $${values.length}`);
  }
  if (filters.year) {
    values.push(filters.year);
    conditions.push(`EXTRACT(YEAR FROM e.start_date) = $${values.length}`);
  }
  if (filters.completion_status) {
    values.push(filters.completion_status);
    conditions.push(`e.completion_status = $${values.length}`);
  }

  const { rows } = await client.query(
    `
      SELECT
        e.course,
        EXTRACT(MONTH FROM e.start_date)::int AS month_num,
        COUNT(*)::int AS total
      FROM enrollments e
      WHERE ${conditions.join(' AND ')}
      GROUP BY e.course, EXTRACT(MONTH FROM e.start_date)
      ORDER BY e.course ASC, month_num ASC
    `,
    values,
  );
  return rows;
}

async function enquiryFigures(filters = {}, client = pool) {
  const values = [];
  const conditions = ['eq.enquiry_date IS NOT NULL'];

  if (filters.institute) {
    values.push(filters.institute);
    conditions.push(`eq.institute = $${values.length}`);
  }
  if (filters.year) {
    values.push(filters.year);
    conditions.push(`EXTRACT(YEAR FROM eq.enquiry_date) = $${values.length}`);
  }
  if (filters.lead_status) {
    values.push(filters.lead_status);
    conditions.push(`eq.lead_status = $${values.length}`);
  }
  if (filters.demo_status) {
    values.push(filters.demo_status);
    conditions.push(`eq.demo_status = $${values.length}`);
  }
  if (filters.enquiry_type) {
    values.push(filters.enquiry_type);
    conditions.push(`eq.enquiry_type = $${values.length}`);
  }
  if (filters.starred) {
    conditions.push("eq.is_starred = TRUE");
  }
  if (filters.assigned_to === UNASSIGNED) {
    conditions.push("eq.assigned_to IS NULL");
  } else if (filters.assigned_to) {
    values.push(filters.assigned_to);
    conditions.push(`eq.assigned_to = $${values.length}`);
  }

  const { rows } = await client.query(
    `
      SELECT
        eq.course,
        EXTRACT(MONTH FROM eq.enquiry_date)::int AS month_num,
        COUNT(*)::int AS total
      FROM enquiries eq
      WHERE ${conditions.join(' AND ')}
      GROUP BY eq.course, EXTRACT(MONTH FROM eq.enquiry_date)
      ORDER BY eq.course ASC, month_num ASC
    `,
    values,
  );
  return rows;
}

/**
 * One tab of the Placement Report. Every non-dropout student is listed (In
 * Progress too, not only courses that ended 60+ days ago), split by whether
 * they've been contacted.
 */
async function placementRows(filters, contacted, client) {
  const values = [];
  const conditions = [
    REPORTABLE_ENROLLMENT,
    contacted ? "e.contacted_date IS NOT NULL" : "e.contacted_date IS NULL",
  ];

  if (filters.fromDate) {
    values.push(filters.fromDate);
    conditions.push(`e.start_date >= $${values.length}`);
  }
  if (filters.toDate) {
    values.push(filters.toDate);
    conditions.push(`e.start_date <= $${values.length}`);
  }
  if (filters.course) {
    values.push(filters.course);
    conditions.push(`e.course = $${values.length}`);
  }
  // Placement status only means something once a student has been contacted
  if (contacted && filters.status) {
    values.push(filters.status);
    conditions.push(`e.placement_status = $${values.length}`);
  }
  const courseStatus = courseStatusCondition(filters.courseStatus);
  if (courseStatus) conditions.push(courseStatus);
  const hrPortal = hrPortalCondition(filters.hrPortal);
  if (hrPortal) conditions.push(hrPortal);
  const cvStatus = cvStatusCondition(filters.cvStatus);
  if (cvStatus) conditions.push(cvStatus);

  // No LIMIT: the page lists every student and paginates in the browser.
  const { rows } = await client.query(
    `
      SELECT
        e.id,
        e.student_id        AS "studentId",
        u.name,
        u.phone,
        e.course,
        e.completion_status AS "completionStatus",
        -- Only a completed course has a meaningful end date
        CASE WHEN e.completion_status = 'COMPLETED' THEN e.end_date END AS "courseEndDate",
        e.placement_status  AS "placementStatus",
        e.company_name      AS "companyName",
        e.contacted_date    AS "contactedDate",
        EXISTS (SELECT 1 FROM cvs WHERE cvs.student_id = u.id) AS "hasCv",
        u.is_approved       AS "isApproved",
        sp.recruiter_hidden_reason AS "recruiterHiddenReason",
        sp.recruiter_hidden_at     AS "recruiterHiddenAt"
      FROM enrollments e
      JOIN users u ON e.student_id = u.id
      LEFT JOIN student_profiles sp ON sp.user_id = e.student_id
      WHERE ${conditions.join(" AND ")}
      ORDER BY ${contacted ? "e.contacted_date DESC" : "e.end_date ASC NULLS LAST"}, u.name ASC
    `,
    values,
  );
  return allRowsResult(rows);
}

async function placementNotContacted(filters = {}, client = pool) {
  return placementRows(filters, false, client);
}

async function placementContacted(filters = {}, client = pool) {
  return placementRows(filters, true, client);
}

async function updatePlacementContact(enrollmentId, data, client = pool) {
  const { rows } = await client.query(
    `
      UPDATE enrollments
      SET placement_status = $1,
          company_name     = $2,
          contacted_date   = CURRENT_DATE
      WHERE id = $3 AND deleted = FALSE
      RETURNING
        id,
        placement_status  AS "placementStatus",
        company_name      AS "companyName",
        contacted_date    AS "contactedDate"
    `,
    [data.placementStatus, data.companyName || null, enrollmentId],
  );
  return rows[0];
}

async function revertPlacementContact(enrollmentId, client = pool) {
  const { rows } = await client.query(
    `
      UPDATE enrollments
      SET contacted_date = NULL
      WHERE id = $1 AND deleted = FALSE
      RETURNING
        id,
        placement_status  AS "placementStatus",
        company_name      AS "companyName",
        contacted_date    AS "contactedDate"
    `,
    [enrollmentId],
  );
  return rows[0];
}

export { candidateFilterReport, setRecruiterVisibility, feeDueReport, enrollmentFigures, enquiryFigures, placementNotContacted, placementContacted, updatePlacementContact, revertPlacementContact, addBulkComment, updateCandidateRemark, getCvsByStudentIds, getCvKeysByStudentIds, getStudentEmails };

export default { candidateFilterReport, setRecruiterVisibility, feeDueReport, enrollmentFigures, enquiryFigures, placementNotContacted, placementContacted, updatePlacementContact, revertPlacementContact, addBulkComment, updateCandidateRemark, getCvsByStudentIds, getCvKeysByStudentIds, getStudentEmails };
