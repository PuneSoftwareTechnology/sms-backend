/**
 * Lets admins take a student off the recruiter portal (placed, not looking,
 * not responding, ...) and put them back later.
 *
 * student_profiles.recruiter_hidden_reason — NULL means visible to recruiters;
 *   otherwise one of PLACED | NOT_LOOKING | NOT_RESPONDING | OTHER.
 * student_profiles.recruiter_hidden_at / recruiter_hidden_by — when and by whom.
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
      ALTER TABLE student_profiles
        ADD COLUMN IF NOT EXISTS recruiter_hidden_reason VARCHAR(30),
        ADD COLUMN IF NOT EXISTS recruiter_hidden_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS recruiter_hidden_by UUID REFERENCES users(id) ON DELETE SET NULL
    `);
    console.log("Added student_profiles.recruiter_hidden_* columns");

    console.log("\nMigration successful!");
  } catch (err) {
    console.error("Migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

migrate();
