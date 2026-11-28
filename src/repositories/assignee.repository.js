import pool from "../config/db.js";

/** Staff accounts (Access Management users) that can be assigned enquiries. */
const STAFF_ROLES = ["SUPER_ADMIN", "ADMIN", "INTERN"];

const ASSIGNEE_COLUMNS = `
  a.id,
  a.user_id,
  u.name,
  u.email,
  u.role::text AS role,
  a.created_at,
  (SELECT COUNT(*)::int FROM enquiries e WHERE e.assigned_to = a.user_id) AS enquiry_count
`;

async function listAssignees(client = pool) {
  const { rows } = await client.query(
    `SELECT ${ASSIGNEE_COLUMNS}
       FROM assignees a
       JOIN users u ON u.id = a.user_id
      ORDER BY LOWER(u.name) ASC`,
  );
  return rows;
}

/** Staff accounts not yet on the list — the options for "Add". */
async function listCandidates(client = pool) {
  const { rows } = await client.query(
    `SELECT u.id, u.name, u.email, u.role::text AS role
       FROM users u
      WHERE u.role::text = ANY($1::text[])
        AND NOT EXISTS (SELECT 1 FROM assignees a WHERE a.user_id = u.id)
      ORDER BY LOWER(u.name) ASC`,
    [STAFF_ROLES],
  );
  return rows;
}

async function findByUserId(userId, client = pool) {
  const { rows } = await client.query(
    `SELECT ${ASSIGNEE_COLUMNS}
       FROM assignees a
       JOIN users u ON u.id = a.user_id
      WHERE a.user_id = $1`,
    [userId],
  );
  return rows[0] || null;
}

async function findStaffUser(userId, client = pool) {
  const { rows } = await client.query(
    "SELECT id, name, role::text AS role FROM users WHERE id = $1 AND role::text = ANY($2::text[])",
    [userId, STAFF_ROLES],
  );
  return rows[0] || null;
}

async function createAssignee({ userId, createdBy }, client = pool) {
  await client.query(
    "INSERT INTO assignees (user_id, created_by) VALUES ($1, $2)",
    [userId, createdBy || null],
  );
  return findByUserId(userId, client);
}

async function deleteAssignee(id, client = pool) {
  const { rows } = await client.query(
    `WITH removed AS (
       DELETE FROM assignees WHERE id = $1 RETURNING id, user_id
     )
     SELECT removed.id, removed.user_id, u.name
       FROM removed
       JOIN users u ON u.id = removed.user_id`,
    [id],
  );
  return rows[0] || null;
}

export {
  STAFF_ROLES,
  listAssignees,
  listCandidates,
  findByUserId,
  findStaffUser,
  createAssignee,
  deleteAssignee,
};

export default {
  listAssignees,
  listCandidates,
  findByUserId,
  findStaffUser,
  createAssignee,
  deleteAssignee,
};
