/**
 * Working students enter their Current CTC and Notice Period; recruiters see
 * both on the HR portal and can filter by them.
 *
 * student_profiles.current_ctc        — lakhs per annum (e.g. 4.50), NULL if not working.
 * student_profiles.notice_period_days — 0 (immediate), 15, 30, 60 or 90; NULL if not working.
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
        ADD COLUMN IF NOT EXISTS current_ctc NUMERIC(5,2),
        ADD COLUMN IF NOT EXISTS notice_period_days SMALLINT
    `);
    console.log("Added student_profiles.current_ctc and notice_period_days");

    console.log("\nMigration successful!");
  } catch (err) {
    console.error("Migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

migrate();
