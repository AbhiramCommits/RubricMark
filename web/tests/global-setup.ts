import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = path.dirname(fileURLToPath(import.meta.url));
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5433/rubricmark_test";

function databaseName(url: string): string {
  return new URL(url).pathname.replace(/^\//, "");
}

export async function setup(): Promise<void> {
  const target = new URL(TEST_DATABASE_URL);
  const name = databaseName(TEST_DATABASE_URL);
  const adminUrl = new URL(TEST_DATABASE_URL);
  adminUrl.pathname = "/postgres";

  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  const existing = await admin.query(
    "select 1 from pg_database where datname = $1",
    [name],
  );
  if (existing.rowCount === 0) {
    await admin.query(`create database "${name.replaceAll('"', '""')}"`);
  }
  await admin.end();

  const client = new pg.Client({ connectionString: target.toString() });
  await client.connect();
  await client.query("drop schema public cascade");
  await client.query("create schema public");
  await client.query("grant all on schema public to public");
  await client.end();

  execFileSync(
    process.execPath,
    [path.resolve(here, "../../db/migrate.mjs")],
    {
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      stdio: "inherit",
    },
  );
}

export async function teardown(): Promise<void> {
  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  await client.query("drop schema public cascade");
  await client.query("create schema public");
  await client.end();
}
