/**
 * `pnpm --filter @pactlab/api migrate:deployed` — the one-off migration task a
 * deploy runs before any service rolls out (ADR 0019). As the schema owner:
 * create the runtime roles if missing (the same roles and rights as
 * `infra/local/postgres-init/01-roles.sql`), set the runtime login's password
 * from its secret, then apply pending Prisma migrations. Exits non-zero on
 * any failure, which stops the deploy. Never prints credentials.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyDatabaseUrls } from '@pactlab/config';
import pg from 'pg';

applyDatabaseUrls();
const ownerUrl = process.env['DATABASE_MIGRATION_URL'];
const runtimeUser = process.env['DB_USER'] ?? 'pactlab_api';
const runtimePassword = process.env['DB_PASSWORD'];
if (!ownerUrl || !runtimePassword) {
  process.stderr.write('migrate: DB_HOST, DB_OWNER_USER, DB_OWNER_PASSWORD and DB_PASSWORD are required\n');
  process.exit(2);
}
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(runtimeUser)) {
  process.stderr.write('migrate: DB_USER must be a plain role name\n');
  process.exit(2);
}

const client = new pg.Client({ connectionString: ownerUrl });
await client.connect();
try {
  await client.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pactlab_app') THEN
      CREATE ROLE pactlab_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    END IF;
  END $$;`);
  const exists = (await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [runtimeUser])).rowCount === 1;
  const password = client.escapeLiteral(runtimePassword);
  // Created with its restrictions once. Later runs only refresh login and password: on RDS the owner is not a
  // superuser and may not even restate SUPERUSER/BYPASSRLS. The API refuses to start if they ever drift
  // (assertRuntimeRoleIsolation), so the restrictions stay checked on every start.
  await client.query(
    exists
      ? `ALTER ROLE ${runtimeUser} WITH LOGIN PASSWORD ${password}`
      : `CREATE ROLE ${runtimeUser} LOGIN PASSWORD ${password} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT`,
  );
  await client.query(`GRANT pactlab_app TO ${runtimeUser}`);
  process.stdout.write(`migrate: runtime role ${exists ? 'updated' : 'created'}\n`);
} finally {
  await client.end();
}

const dbPackage = fileURLToPath(new URL('../../../../packages/db', import.meta.url));

// A migration that failed is recorded as failed, and Prisma then refuses every later deploy (P3009).
// Prisma does not run a migration file as one transaction, so a failed one may have applied part of
// itself (live, 2026-11-14). The ones named here are re-runnable (every statement safe to repeat, and
// the file one explicit transaction); for them the record is cleared so the fixed file runs again.
// Any other failed migration still stops the deploy, for a person to look at.
const RETRY_AFTER_FIX = new Set(['20261204000000_investment_committee', '20261205000000_letters_of_intent', '20261206000000_brand_kits', '20270128000000_reader_language']);
const history = new pg.Client({ connectionString: ownerUrl });
await history.connect();
let retry: string[] = [];
try {
  const table = await history.query(`SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS present`);
  if ((table.rows[0] as { present: boolean }).present) {
    const rows = await history.query(`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL`);
    retry = rows.rows.map((row: { migration_name: string }) => row.migration_name).filter((name) => RETRY_AFTER_FIX.has(name));
  }
} finally {
  await history.end();
}
// Prisma's own binary, not `pnpm exec`: pnpm would check and reinstall dependencies first.
for (const name of retry) {
  process.stdout.write(`migrate: clearing the failed record of ${name} (rolled back; the file is fixed)\n`);
  execFileSync('./node_modules/.bin/prisma', ['migrate', 'resolve', '--rolled-back', name], { cwd: dbPackage, stdio: 'inherit', env: process.env });
}
// Live traffic can deadlock or out-wait a migration's lock (live, 2026-11-28). A re-runnable migration that fails
// that way is one transaction, so it left nothing behind: clear its record and try again, a few times.
for (let attempt = 1; ; attempt += 1) {
  try {
    execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], { cwd: dbPackage, stdio: 'inherit', env: process.env });
    break;
  } catch (error) {
    if (attempt >= 3) throw error;
    const failed = await (async (): Promise<string[]> => {
      const again = new pg.Client({ connectionString: ownerUrl });
      await again.connect();
      try {
        const rows = await again.query(`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL`);
        return rows.rows.map((row: { migration_name: string }) => row.migration_name);
      } finally {
        await again.end();
      }
    })();
    if (failed.length === 0 || !failed.every((name) => RETRY_AFTER_FIX.has(name))) throw error;
    for (const name of failed) {
      process.stdout.write(`migrate: ${name} failed (attempt ${attempt}); clearing its record and retrying in 15s\n`);
      execFileSync('./node_modules/.bin/prisma', ['migrate', 'resolve', '--rolled-back', name], { cwd: dbPackage, stdio: 'inherit', env: process.env });
    }
    await new Promise((done) => setTimeout(done, 15_000));
  }
}
process.stdout.write('migrate: done\n');
