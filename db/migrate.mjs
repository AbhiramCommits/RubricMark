import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveDatabaseUrl, withClient } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, 'migrations');

export async function runMigrations(databaseUrl) {
  const url = resolveDatabaseUrl(databaseUrl);
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  if (files.length === 0) {
    throw new Error(`No migrations found in ${migrationsDir}`);
  }

  const applied = await withClient(url, async (client) => {
    await client.query(`
      create table if not exists schema_migrations (
        filename text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
      )
    `);

    const existing = await client.query(
      'select filename, checksum from schema_migrations',
    );
    const known = new Map(existing.rows.map((row) => [row.filename, row.checksum]));
    const appliedNow = [];

    for (const file of files) {
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const previous = known.get(file);

      if (previous) {
        if (previous !== checksum) {
          throw new Error(
            `Migration ${file} has changed since it was applied. Create a new numbered migration instead.`,
          );
        }
        continue;
      }

      await client.query('begin');
      try {
        await client.query(sql);
        await client.query(
          'insert into schema_migrations (filename, checksum) values ($1, $2)',
          [file, checksum],
        );
        await client.query('commit');
        appliedNow.push(file);
      } catch (error) {
        await client.query('rollback');
        throw new Error(`Migration ${file} failed: ${error.message}`, { cause: error });
      }
    }

    return appliedNow;
  });

  if (applied.length === 0) {
    console.log(`Database schema is up to date (${files.length} migrations tracked).`);
  } else {
    for (const file of applied) console.log(`Applied ${file}`);
  }
  return applied;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runMigrations().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
