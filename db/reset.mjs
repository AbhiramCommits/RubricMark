import { pathToFileURL } from 'node:url';
import { resolveDatabaseUrl, withClient } from './lib.mjs';
import { runMigrations } from './migrate.mjs';
import { runSeed } from './seed.mjs';

export async function resetDatabase(databaseUrl) {
  const url = resolveDatabaseUrl(databaseUrl);
  await withClient(url, async (client) => {
    await client.query('drop schema public cascade');
    await client.query('create schema public');
    await client.query('grant all on schema public to public');
  });
  await runMigrations(url);
  await runSeed(url);
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  resetDatabase().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
