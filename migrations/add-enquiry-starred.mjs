/**
 * enquiries.is_starred BOOLEAN — lets admins star important leads on the
 * Enquiry sheet and filter by them there and on the Enquiry Figures report.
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

    await client.query(
      "ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS is_starred BOOLEAN NOT NULL DEFAULT FALSE",
    );
    console.log("Added enquiries.is_starred column");

    await client.query(
      "CREATE INDEX IF NOT EXISTS idx_enquiries_is_starred ON enquiries (is_starred) WHERE is_starred",
    );
    console.log("Added partial index on starred enquiries");

    console.log("\nMigration successful!");
  } catch (err) {
    console.error("Migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

migrate();
