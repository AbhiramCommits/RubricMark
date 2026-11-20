import {
  Pool,
  type PoolClient,
  type PoolConfig,
  type QueryResult,
  type QueryResultRow,
} from "pg";

const DEFAULT_DATABASE_URL =
  "postgres://postgres:postgres@localhost:5433/rubricmark";

// Next.js development mode re-evaluates modules on hot reload. Cache the pool
// on globalThis so we do not leak connections.
const globalForPg = globalThis as unknown as {
  rubricmarkPool?: Pool;
};

export function getDatabaseUrl(): string {
  return process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
}

export function getPool(): Pool {
  if (!globalForPg.rubricmarkPool) {
    const config: PoolConfig = {
      connectionString: getDatabaseUrl(),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    };
    const pool = new Pool(config);
    pool.on("error", (error) => {
      console.error("[db] idle client error", error.message);
    });
    globalForPg.rubricmarkPool = pool;
  }
  return globalForPg.rubricmarkPool;
}

export async function query<T extends QueryResultRow>(
  text: string,
  values: readonly unknown[] = [],
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, values as unknown[]);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
