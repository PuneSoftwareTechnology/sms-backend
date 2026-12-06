import pool from "../config/db.js";
import { parsePagination, paginatedResult } from '../validators/common.validator.js';
import {
  REPORTABLE_ENROLLMENT,
  courseStatusCondition,
  cvStatusCondition,
  TECHNICAL_SCORE_PCT,
  allRowsResult,
} from './reportScope.js';

// Shortlist rows are kept when an admin takes a student off the recruiter
// portal, so restoring them brings the shortlist back; they are only hidden.
const NOT_HIDDEN_FROM_RECRUITERS = `NOT EXISTS (
  SELECT 1 FROM student_profiles hsp
  WHERE hsp.user_id = rs.student_id AND hsp.recruiter_hidden_reason IS NOT NULL
)`;

/** IDs among `studentIds` that an admin has taken off the recruiter portal. */
async function findHiddenStudentIds(studentIds, client = pool) {
  if (!studentIds.length) return [];
  const { rows } = await client.query(
    `SELECT user_id FROM student_profiles
     WHERE user_id = ANY($1::uuid[]) AND recruiter_hidden_reason IS NOT NULL`,
    [studentIds],
  );
  return rows.map((r) => r.user_id);
}

// Highest qualification: post-graduation if filled in (e.g. MBA), otherwise
// graduation (e.g. B.Tech). Placeholders like "n/a" count as empty.
const HIGHEST_EDUCATION = `COALESCE(
  CASE WHEN LOWER(TRIM(sp.post_graduation)) IN ('', 'na', 'n/a', 'none', 'nil', '-')
       THEN NULL ELSE TRIM(sp.post_graduation) END,
  CASE WHEN LOWER(TRIM(sp.graduation)) IN ('', 'na', 'n/a', 'none', 'nil', '-')
       THEN NULL ELSE TRIM(sp.graduation) END
)`;

async function findCandidates(filters = {}, recruiterId, client = pool) {
  // $1 is the recruiter (for the shortlist join); filter params follow
  const values = [recruiterId];
  const conditions = [
    "u.role = 'STUDENT'",
    "u.is_approved = true",
    // Every non-dropout student is listed, In Progress as well as Completed
    REPORTABLE_ENROLLMENT,
    // Admins take placed / unresponsive students off the portal
    "sp.recruiter_hidden_reason IS NULL",
  ];

  if (filters.city) {
    values.push(filters.city);
    conditions.push(`sp.city = $${values.length}`);
  }
  if (filters.area) {
    values.push(filters.area);
    conditions.push(`sp.area = $${values.length}`);
  }
  if (filters.course) {
    values.push(filters.course);
    conditions.push(`e.course = $${values.length}`);
  }
  const courseStatus = courseStatusCondition(filters.courseStatus);
  if (courseStatus) conditions.push(courseStatus);
  const cvStatus = cvStatusCondition(filters.cvStatus);
  if (cvStatus) conditions.push(cvStatus);
  if (filters.minExperience !== undefined) {
    values.push(filters.minExperience);
    conditions.push(`COALESCE(sp.it_exp_years, 0) >= $${values.length}`);
  }
  if (filters.maxExperience !== undefined) {
    values.push(filters.maxExperience);
    conditions.push(`COALESCE(sp.it_exp_years, 0) <= $${values.length}`);
  }
  if (filters.minTechnicalScore !== undefined) {
    values.push(filters.minTechnicalScore);
    conditions.push(`${TECHNICAL_SCORE_PCT} >= $${values.length}`);
  }
  if (filters.minCommunicationScore !== undefined) {
    values.push(filters.minCommunicationScore);
    conditions.push(`COALESCE(ev.communication_score, 0) >= $${values.length}`);
  }
  // Not-working students have no CTC / notice period: they count as 0
  // (no current salary, can join immediately), so they stay in the results.
  if (filters.maxCtc !== undefined) {
    values.push(filters.maxCtc);
    conditions.push(`COALESCE(sp.current_ctc, 0) <= $${values.length}`);
  }
  if (filters.maxNoticeDays !== undefined) {
    values.push(filters.maxNoticeDays);
    conditions.push(`COALESCE(sp.notice_period_days, 0) <= $${values.length}`);
  }
  if (filters.shortlistedOnly) {
    conditions.push('rs.id IS NOT NULL');
  }

  // No LIMIT: the page lists every candidate and paginates in the browser.
  const { rows } = await client.query(
    `
      SELECT
        u.id,
        u.name,
        ${HIGHEST_EDUCATION}          AS "education",
        sp.city,
        sp.area,
        e.course,
        e.completion_status           AS "completionStatus",
        COALESCE(sp.it_exp_years, 0)  AS "itExperienceYears",
        COALESCE(sp.it_exp_months, 0) AS "itExperienceMonths",
        sp.current_ctc::float         AS "currentCtc",
        sp.notice_period_days         AS "noticePeriodDays",
        COALESCE(ts.marks_scored, 0)::int  AS "technicalMarksScored",
        COALESCE(ts.total_marks, 0)::int   AS "technicalTotalMarks",
        COALESCE(ev.technical_score, 0)::numeric     AS "technicalScore",
        COALESCE(ev.communication_score, 0)::numeric AS "communicationScore",
        cv.file_url                   AS "cvUrl",
        ps.file_url                   AS "projectUrl",
        CASE WHEN rs.id IS NOT NULL THEN true ELSE false END AS "isShortlisted",
        rs.created_at                 AS "shortlistedAt"
      FROM users u
      LEFT JOIN student_profiles sp ON u.id = sp.user_id
      LEFT JOIN enrollments e ON u.id = e.student_id AND e.deleted = FALSE
      LEFT JOIN evaluations ev ON ev.enrollment_id = e.id
      LEFT JOIN (
        SELECT a.user_id, t.course,
               SUM(a.score)::int       AS marks_scored,
               SUM(a.total_marks)::int AS total_marks
        FROM attempts a
        JOIN tests t ON a.test_id = t.id
        WHERE a.status IN ('submitted', 'expired') AND a.reset_at IS NULL
        GROUP BY a.user_id, t.course
      ) ts ON ts.user_id = u.id AND ts.course = e.course
      LEFT JOIN cvs cv ON u.id = cv.student_id
      LEFT JOIN project_submissions ps ON ps.student_id = u.id
      LEFT JOIN recruiter_shortlists rs
        ON rs.student_id = u.id AND rs.recruiter_id = $1 AND rs.course = e.course
      WHERE ${conditions.join(" AND ")}
      -- Completed profiles first (HR wants placement-ready candidates on top),
      -- newest first within each group
      ORDER BY (e.completion_status = 'COMPLETED') DESC, u.created_at DESC
    `,
    values,
  );

  return allRowsResult(rows);
}

// Counts distinct students, so opening the same CV again doesn't use up
// another download. Every download is still logged.
async function countRecruiterDownloads(recruiterId, client = pool) {
  const { rows } = await client.query(
    "SELECT COUNT(DISTINCT student_id)::int AS total FROM recruiter_download_logs WHERE recruiter_id = $1",
    [recruiterId],
  );
  return Number(rows[0].total || 0);
}

async function hasDownloaded(recruiterId, studentId, client = pool) {
  const { rows } = await client.query(
    "SELECT 1 FROM recruiter_download_logs WHERE recruiter_id = $1 AND student_id = $2 LIMIT 1",
    [recruiterId, studentId],
  );
  return rows.length > 0;
}

async function insertDownloadLog(recruiterId, studentId, client = pool) {
  const { rows } = await client.query(
    "INSERT INTO recruiter_download_logs (recruiter_id, student_id) VALUES ($1, $2) RETURNING *",
    [recruiterId, studentId],
  );
  return rows[0];
}

async function shortlistExists(payload, client = pool) {
  const { rows } = await client.query(
    `
      SELECT id FROM recruiter_shortlists
      WHERE recruiter_id = $1 AND student_id = $2 AND course = $3
      LIMIT 1
    `,
    [payload.recruiterId, payload.studentId, payload.course],
  );
  return Boolean(rows[0]);
}

async function insertShortlist(payload, client = pool) {
  const { rows } = await client.query(
    "INSERT INTO recruiter_shortlists (recruiter_id, student_id, course) VALUES ($1, $2, $3) RETURNING *",
    [payload.recruiterId, payload.studentId, payload.course],
  );
  return rows[0];
}

// A student can be shortlisted once per course. With a course, only that
// course's entry goes; without one (older clients), all of the student's do.
async function removeShortlist(recruiterId, studentId, course, client = pool) {
  const values = [recruiterId, studentId];
  let courseCondition = "";
  if (course) {
    values.push(course);
    courseCondition = " AND course = $3";
  }
  const { rows } = await client.query(
    `DELETE FROM recruiter_shortlists WHERE recruiter_id = $1 AND student_id = $2${courseCondition} RETURNING id`,
    values,
  );
  return rows[0] || null;
}

async function bulkRemoveShortlist(recruiterId, studentIds, client = pool) {
  const { rowCount } = await client.query(
    "DELETE FROM recruiter_shortlists WHERE recruiter_id = $1 AND student_id = ANY($2::uuid[])",
    [recruiterId, studentIds],
  );
  return rowCount;
}

/** Removes exact (student, course) shortlist entries. */
async function bulkRemoveShortlistItems(recruiterId, items, client = pool) {
  const { rowCount } = await client.query(
    `DELETE FROM recruiter_shortlists rs
     USING unnest($2::uuid[], $3::text[]) AS i(student_id, course)
     WHERE rs.recruiter_id = $1 AND rs.student_id = i.student_id AND rs.course = i.course`,
    [recruiterId, items.map((i) => i.studentId), items.map((i) => i.course)],
  );
  return rowCount;
}

async function bulkInsertShortlists(recruiterId, items, client = pool) {
  if (!items.length) return 0;
  const values = [];
  const placeholders = items.map((item, i) => {
    const base = i * 3;
    values.push(recruiterId, item.studentId, item.course);
    return `($${base + 1}, $${base + 2}, $${base + 3})`;
  });
  const { rowCount } = await client.query(
    `INSERT INTO recruiter_shortlists (recruiter_id, student_id, course)
     VALUES ${placeholders.join(', ')}
     ON CONFLICT (recruiter_id, student_id, course) DO NOTHING`,
    values,
  );
  return rowCount;
}

async function getRecruiterShortlist(recruiterId, filters = {}, client = pool) {
  const { page, limit, offset } = parsePagination(filters);

  const countResult = await client.query(
    `SELECT COUNT(*)::int AS total FROM recruiter_shortlists rs
     JOIN enrollments e ON e.student_id = rs.student_id AND e.deleted = FALSE
     WHERE rs.recruiter_id = $1 AND ${NOT_HIDDEN_FROM_RECRUITERS}`,
    [recruiterId],
  );
  const total = countResult.rows[0].total;

  const { rows } = await client.query(
    `
      SELECT
        rs.id,
        rs.recruiter_id   AS "recruiterId",
        ru.name            AS "recruiterName",
        rs.course,
        u.name             AS "studentName",
        rs.student_id      AS "studentId",
        COALESCE(rs.shortlisted_at, rs.created_at) AS "dateOfShortlist"
      FROM recruiter_shortlists rs
      JOIN users u  ON rs.student_id  = u.id
      JOIN users ru ON rs.recruiter_id = ru.id
      JOIN enrollments e ON e.student_id = rs.student_id AND e.deleted = FALSE
      WHERE rs.recruiter_id = $1 AND ${NOT_HIDDEN_FROM_RECRUITERS}
      ORDER BY COALESCE(rs.shortlisted_at, rs.created_at) DESC
      LIMIT $2 OFFSET $3
    `,
    [recruiterId, limit, offset],
  );
  return paginatedResult(rows, total, page, limit);
}

async function getAdminRecruiterShortlist(filters = {}, client = pool) {
  // Dropped-out students leave this report like the other placement reports
  const whereConditions = [REPORTABLE_ENROLLMENT];
  const whereValues = [];

  if (filters.recruiter) {
    whereValues.push(filters.recruiter);
    whereConditions.push(`rs.recruiter_id = $${whereValues.length}`);
  }
  if (filters.course) {
    whereValues.push(filters.course);
    whereConditions.push(`rs.course = $${whereValues.length}`);
  }
  if (filters.year) {
    whereValues.push(Number(filters.year));
    whereConditions.push(`EXTRACT(YEAR FROM COALESCE(rs.shortlisted_at, rs.created_at)) = $${whereValues.length}`);
  }

  // The enrollment for the shortlisted course (latest one if the course is
  // missing). Joining every enrollment used to repeat a shortlist once per
  // course the student had taken.
  const enrollmentJoin = `
    JOIN LATERAL (
      SELECT *
      FROM enrollments e1
      WHERE e1.student_id = rs.student_id AND e1.deleted = FALSE
      ORDER BY (e1.course = rs.course) DESC NULLS LAST, e1.created_at DESC
      LIMIT 1
    ) e ON true
  `;

  // No LIMIT: the page lists every shortlist and paginates in the browser.
  const { rows } = await client.query(
    `
      SELECT
        rs.id,
        rs.recruiter_id   AS "recruiterId",
        ru.name            AS "recruiterName",
        COALESCE(rp.company_name, '') AS "companyName",
        rs.course,
        e.completion_status AS "completionStatus",
        u.name             AS "studentName",
        rs.student_id      AS "studentId",
        COALESCE(rs.shortlisted_at, rs.created_at) AS "dateOfShortlist"
      FROM recruiter_shortlists rs
      JOIN users u  ON rs.student_id  = u.id
      JOIN users ru ON rs.recruiter_id = ru.id
      LEFT JOIN recruiter_profiles rp ON rs.recruiter_id = rp.user_id
      ${enrollmentJoin}
      WHERE ${whereConditions.join(' AND ')}
      ORDER BY COALESCE(rs.shortlisted_at, rs.created_at) DESC
    `,
    whereValues,
  );

  // Fetch distinct recruiters and courses for filter dropdowns
  const recruitersResult = await client.query(
    `SELECT DISTINCT rs.recruiter_id AS id, ru.name
     FROM recruiter_shortlists rs
     JOIN users ru ON rs.recruiter_id = ru.id
     ORDER BY ru.name`,
  );
  const coursesResult = await client.query(
    `SELECT DISTINCT course FROM recruiter_shortlists WHERE course IS NOT NULL ORDER BY course`,
  );

  return {
    ...allRowsResult(rows),
    recruiters: recruitersResult.rows,
    courses: coursesResult.rows.map((r) => r.course),
  };
}

async function getDistinctCities(client = pool) {
  const { rows } = await client.query(
    `SELECT DISTINCT sp.city FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE u.role = 'STUDENT' AND u.is_approved = true AND sp.city IS NOT NULL AND sp.city != ''
     ORDER BY sp.city`
  );
  return rows.map((r) => r.city);
}

async function getDistinctAreas(client = pool) {
  const { rows } = await client.query(
    `SELECT DISTINCT sp.area FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE u.role = 'STUDENT' AND u.is_approved = true AND sp.area IS NOT NULL AND sp.area != ''
     ORDER BY sp.area`
  );
  return rows.map((r) => r.area);
}

async function getDistinctExperienceYears(client = pool) {
  const { rows } = await client.query(
    `SELECT DISTINCT COALESCE(sp.it_exp_years, 0) AS years FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE u.role = 'STUDENT' AND u.is_approved = true
     ORDER BY years`
  );
  return rows.map((r) => r.years);
}

async function createRecruiter(payload, client = pool) {
  const needsTransaction = client === pool;
  const dbClient = needsTransaction ? await pool.connect() : client;

  try {
    if (needsTransaction) await dbClient.query("BEGIN");

    const userQuery = `
      INSERT INTO users (name, email, phone, password_hash, role, is_active, is_approved)
      VALUES ($1, $2, $3, $4, 'RECRUITER', true, true)
      RETURNING id, name, email, phone, role, is_active, is_approved, created_at
    `;
    const { rows: userRows } = await dbClient.query(userQuery, [
      payload.name,
      payload.email,
      payload.phone || null,
      payload.passwordHash,
    ]);
    const user = userRows[0];

    await dbClient.query(
      "INSERT INTO recruiter_profiles (user_id, company_name, designation) VALUES ($1, $2, $3)",
      [user.id, payload.companyName || null, payload.designation || null],
    );

    if (needsTransaction) await dbClient.query("COMMIT");

    return {
      ...user,
      companyName: payload.companyName,
      designation: payload.designation,
    };
  } catch (error) {
    if (needsTransaction) await dbClient.query("ROLLBACK");
    throw error;
  } finally {
    if (needsTransaction) dbClient.release();
  }
}

async function findById(id, client = pool) {
  const { rows } = await client.query(
    `
      SELECT u.id, u.name, u.email, u.phone, u.role, u.is_active, u.is_approved,
             rp.company_name AS "companyName", rp.designation, u.last_login AS "lastLogin"
      FROM users u
      LEFT JOIN recruiter_profiles rp ON u.id = rp.user_id
      WHERE u.id = $1 AND u.role = 'RECRUITER'
    `,
    [id],
  );
  return rows[0] || null;
}

async function listAllRecruiters(filters = {}, client = pool) {
  const { page, limit, offset } = parsePagination(filters);

  const countResult = await client.query(
    "SELECT COUNT(*)::int AS total FROM users WHERE role = 'RECRUITER'",
  );
  const total = countResult.rows[0].total;

  const { rows } = await client.query(
    `
      SELECT u.id, u.name, u.email, u.phone, u.is_active, u.is_approved, u.created_at,
             rp.company_name AS "companyName", rp.designation, u.last_login AS "lastLogin"
      FROM users u
      LEFT JOIN recruiter_profiles rp ON u.id = rp.user_id
      WHERE u.role = 'RECRUITER'
      ORDER BY u.created_at DESC
      LIMIT $1 OFFSET $2
    `,
    [limit, offset],
  );
  return paginatedResult(rows, total, page, limit);
}

async function updateRecruiter(id, payload, client = pool) {
  const needsTransaction = client === pool;
  const dbClient = needsTransaction ? await pool.connect() : client;

  try {
    if (needsTransaction) await dbClient.query("BEGIN");

    // Update user fields (name, email, phone)
    const userUpdates = [];
    const userValues = [];
    if (payload.name !== undefined) {
      userValues.push(payload.name);
      userUpdates.push(`name = $${userValues.length}`);
    }
    if (payload.email !== undefined) {
      userValues.push(payload.email);
      userUpdates.push(`email = $${userValues.length}`);
    }
    if (payload.phone !== undefined) {
      userValues.push(payload.phone);
      userUpdates.push(`phone = $${userValues.length}`);
    }
    if (userUpdates.length > 0) {
      userUpdates.push("updated_at = NOW()");
      userValues.push(id);
      await dbClient.query(
        `UPDATE users SET ${userUpdates.join(", ")} WHERE id = $${userValues.length} AND role = 'RECRUITER'`,
        userValues,
      );
    }

    // Update recruiter profile fields (company_name, designation)
    const profileUpdates = [];
    const profileValues = [];
    if (payload.companyName !== undefined) {
      profileValues.push(payload.companyName);
      profileUpdates.push(`company_name = $${profileValues.length}`);
    }
    if (payload.designation !== undefined) {
      profileValues.push(payload.designation);
      profileUpdates.push(`designation = $${profileValues.length}`);
    }
    if (profileUpdates.length > 0) {
      profileValues.push(id);
      await dbClient.query(
        `UPDATE recruiter_profiles SET ${profileUpdates.join(", ")} WHERE user_id = $${profileValues.length}`,
        profileValues,
      );
    }

    if (needsTransaction) await dbClient.query("COMMIT");

    // Return updated recruiter
    return await findById(id, needsTransaction ? pool : client);
  } catch (error) {
    if (needsTransaction) await dbClient.query("ROLLBACK");
    throw error;
  } finally {
    if (needsTransaction) dbClient.release();
  }
}

async function deleteRecruiter(id, client = pool) {
  const { rows } = await client.query(
    "DELETE FROM users WHERE id = $1 AND role = 'RECRUITER' RETURNING id",
    [id],
  );
  return rows[0] || null;
}

export {
  findCandidates,
  findHiddenStudentIds,
  countRecruiterDownloads,
  hasDownloaded,
  insertDownloadLog,
  shortlistExists,
  insertShortlist,
  removeShortlist,
  bulkRemoveShortlist,
  bulkRemoveShortlistItems,
  bulkInsertShortlists,
  getRecruiterShortlist,
  getAdminRecruiterShortlist,
  getDistinctCities,
  getDistinctAreas,
  getDistinctExperienceYears,
  createRecruiter,
  updateRecruiter,
  findById,
  listAllRecruiters,
  deleteRecruiter,
};

export default {
  findCandidates,
  findHiddenStudentIds,
  countRecruiterDownloads,
  hasDownloaded,
  insertDownloadLog,
  shortlistExists,
  insertShortlist,
  removeShortlist,
  bulkRemoveShortlist,
  bulkRemoveShortlistItems,
  bulkInsertShortlists,
  getRecruiterShortlist,
  getAdminRecruiterShortlist,
  getDistinctCities,
  getDistinctAreas,
  getDistinctExperienceYears,
  createRecruiter,
  updateRecruiter,
  findById,
  listAllRecruiters,
  deleteRecruiter,
};
