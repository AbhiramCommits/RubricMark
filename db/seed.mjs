import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveDatabaseUrl, withClient } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function runSeed(databaseUrl) {
  const url = resolveDatabaseUrl(databaseUrl);
  const sql = await readFile(path.join(here, 'seed.sql'), 'utf8');

  await withClient(url, async (client) => {
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  });

  console.log('Seeded 1 course, 2 assignments (4 criteria each), and 30 students.');
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runSeed().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
