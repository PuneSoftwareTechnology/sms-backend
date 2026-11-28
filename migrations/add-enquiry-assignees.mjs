/**
 * "Assigned To" on the Enquiry sheet.
 *
 * - assignees: the staff accounts (Access Management users) a super admin has
 *   allowed in the Assigned To dropdown. Deleting the user drops them from it.
 * - enquiries.assigned_to: the chosen user. Deleting the user clears it.
 *
 * The first version of this migration stored typed-in names (assignees.name and
 * a text enquiries.assigned_to). If that shape is found it is converted, but
 * only while both are still empty, so no assignment can be lost.
 *
 * Safe to re-run.
 */
import dotenv from "dotenv";
import pg from "pg";

dotenv.config();

const { Client } = pg;

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

async function columnType(table, column) {
  const { rows } = await client.query(
    `SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
    [table, column],
  );
  return rows[0]?.data_type ?? null;
}

async function migrate() {
  try {
    await client.connect();
    console.log("Connected to database");
    await client.query("BEGIN");

    // ── Convert the earlier name-based shape (only if it holds no data) ──
    const oldNameColumn = await columnType("assignees", "name");
    const oldAssignedTo = (await columnType("enquiries", "assigned_to")) === "character varying";
    if (oldNameColumn || oldAssignedTo) {
      const { rows } = await client.query(`
        SELECT
          ${oldNameColumn ? "(SELECT COUNT(*) FROM assignees)" : "0"}::int AS names,
          ${oldAssignedTo ? "(SELECT COUNT(*) FROM enquiries WHERE assigned_to IS NOT NULL AND assigned_to <> '')" : "0"}::int AS assigned
      `);
      if (rows[0].names > 0 || rows[0].assigned > 0) {
        throw new Error(
          `Found ${rows[0].names} typed-in assignee name(s) and ${rows[0].assigned} assigned enquir(ies) ` +
            "in the old format. Map them to user accounts by hand before re-running.",
        );
      }
      if (oldNameColumn) {
        await client.query("DROP INDEX IF EXISTS uq_assignees_name_lower");
        await client.query("ALTER TABLE assignees DROP COLUMN name");
        console.log("Dropped assignees.name (was empty)");
      }
      if (oldAssignedTo) {
        await client.query("DROP INDEX IF EXISTS idx_enquiries_assigned_to");
        await client.query("ALTER TABLE enquiries DROP COLUMN assigned_to");
        console.log("Dropped text enquiries.assigned_to (was empty)");
      }
    }

    // ── Final shape ──
    await client.query(`
      CREATE TABLE IF NOT EXISTS assignees (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await client.query(
      "ALTER TABLE assignees ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE CASCADE",
    );
    await client.query("ALTER TABLE assignees ALTER COLUMN user_id SET NOT NULL");
    await client.query(
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_assignees_user_id ON assignees (user_id)",
    );
    console.log("assignees table ready (user accounts)");

    await client.query(
      "ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES users(id) ON DELETE SET NULL",
    );
    await client.query(
      "CREATE INDEX IF NOT EXISTS idx_enquiries_assigned_to ON enquiries (assigned_to)",
    );
    console.log("enquiries.assigned_to ready (user id)");

    await client.query("COMMIT");
    console.log("\nMigration successful!");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

migrate();
