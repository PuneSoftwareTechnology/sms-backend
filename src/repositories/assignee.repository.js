import pool from "../config/db.js";

async function listAssignees(client = pool) {
  const { rows } = await client.query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM enquiries e WHERE e.assigned_to = a.name) AS enquiry_count
       FROM assignees a
      ORDER BY LOWER(a.name) ASC`,
  );
  return rows;
}

async function findByName(name, client = pool) {
  const { rows } = await client.query(
    "SELECT * FROM assignees WHERE LOWER(name) = LOWER($1)",
    [name],
  );
  return rows[0] || null;
}

async function createAssignee({ name, createdBy }, client = pool) {
  const { rows } = await client.query(
    "INSERT INTO assignees (name, created_by) VALUES ($1, $2) RETURNING *",
    [name, createdBy || null],
  );
  return rows[0];
}

async function deleteAssignee(id, client = pool) {
  const { rows } = await client.query(
    "DELETE FROM assignees WHERE id = $1 RETURNING id, name",
    [id],
  );
  return rows[0] || null;
}

export { listAssignees, findByName, createAssignee, deleteAssignee };

export default { listAssignees, findByName, createAssignee, deleteAssignee };
