import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';

// Load the repository-root .env regardless of the caller's working directory.
loadEnv({
  path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env'),
});
loadEnv();

export const DEFAULT_DATABASE_URL =
  'postgres://postgres:postgres@localhost:5433/rubricmark';

export function resolveDatabaseUrl(explicit) {
  return explicit || process.env.DATABASE_URL || DEFAULT_DATABASE_URL;
}

export function makePool(explicitUrl) {
  return new pg.Pool({
    connectionString: resolveDatabaseUrl(explicitUrl),
    max: 5,
  });
}

export async function withClient(url, fn) {
  const pool = makePool(url);
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
    await pool.end();
  }
}
