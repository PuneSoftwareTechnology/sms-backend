import "dotenv/config";
import pg from "pg";
const { Client } = pg;

// Connection string comes from .env (DATABASE_URL); never write it here
const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

try {
  await client.connect();
  const res = await client.query("SELECT * FROM enrollments LIMIT 1");
  console.log("Column Names:", Object.keys(res.rows[0] || {}));
  console.log("Sample Data:", res.rows[0]);
} catch (err) {
  console.error(err);
} finally {
  await client.end();
}
