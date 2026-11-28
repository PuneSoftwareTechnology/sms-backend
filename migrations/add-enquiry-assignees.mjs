/**
 * "Assigned To" on the Enquiry sheet.
 *
 * - assignees: the list of names a super admin allows in the dropdown.
 * - enquiries.assigned_to: the chosen name, stored as text (like enquiries.course)
 *   so removing a name from the list doesn't wipe it off past enquiries.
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

async function migrate() {
  try {
    await client.connect();
    console.log("Connected to database");

    await client.query(`
      CREATE TABLE IF NOT EXISTS assignees (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name VARCHAR(100) NOT NULL,
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await client.query(
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_assignees_name_lower ON assignees (LOWER(name))",
    );
    console.log("Created assignees table");

    await client.query(
      "ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS assigned_to VARCHAR(100)",
    );
    await client.query(
      "CREATE INDEX IF NOT EXISTS idx_enquiries_assigned_to ON enquiries (assigned_to)",
    );
    console.log("Added enquiries.assigned_to column");

    console.log("\nMigration successful!");
  } catch (err) {
    console.error("Migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

migrate();
