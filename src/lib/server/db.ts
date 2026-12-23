import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { schemaSql } from './schema';

type Row = Record<string, unknown>;
export type Query = <T = Row>(sql: string, params?: unknown[]) => Promise<T[]>;
type Database = { backend: 'postgres' | 'local'; transaction<T>(run: (query: Query) => Promise<T>): Promise<T> };

async function openPostgres(connectionString: string): Promise<Database> {
  const { Pool, types } = await import('pg');
  // Sums are bigint in the database and always far below Number.MAX_SAFE_INTEGER.
  types.setTypeParser(20, Number);
  const pool = new Pool({ connectionString, max: 5, connectionTimeoutMillis: 15_000 });
  pool.on('error', error => console.error('Idle database connection failed:', error.message));
  await pool.query(schemaSql);
  return {
    backend: 'postgres',
    async transaction(run) {
      const client = await pool.connect();
      let broken: Error | undefined;
      try {
        await client.query('begin');
        const result = await run(async (sql, params) => (await client.query(sql, params)).rows);
        await client.query('commit');
        return result;
      } catch (error) {
        await client.query('rollback').catch((e: Error) => { broken = e; });
        throw error;
      } finally {
        client.release(broken);
      }
    },
  };
}

/** Embedded Postgres for development and tests only. */
async function openLocal(): Promise<Database> {
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.STARNEX_DATA_DIR?.trim() || join(process.cwd(), '.local-data');
  mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(join(dir, 'pg'));
  await db.exec(schemaSql);
  return {
    backend: 'local',
    transaction: run => db.transaction(tx => run(async <T>(sql: string, params?: unknown[]) => (await tx.query<T>(sql, params)).rows)) as Promise<never>,
  };
}

const shared = globalThis as typeof globalThis & { starnexDb?: Promise<Database> };

export function getDb(): Promise<Database> {
  if (!shared.starnexDb) {
    const url = process.env.DATABASE_URL?.trim();
    const opening = url
      ? openPostgres(url)
      : process.env.NODE_ENV === 'production'
        ? Promise.reject(new Error('DATABASE_URL is not configured'))
        : openLocal();
    // A failed connection must not be remembered, or the app would never recover.
    opening.catch(() => { shared.starnexDb = undefined; });
    shared.starnexDb = opening;
  }
  return shared.starnexDb;
}

export async function transaction<T>(run: (query: Query) => Promise<T>): Promise<T> {
  return (await getDb()).transaction(run);
}
