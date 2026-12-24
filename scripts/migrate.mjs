// Applies new SQL files from supabase/migrations to the production database during the Vercel build,
// so the database is updated before the new code goes live. Needs DATABASE_URL (Supabase session pooler)
// and DATABASE_CA (the Supabase CA certificate, public).
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const DIR = new URL('../supabase/migrations/', import.meta.url);
// Applied by hand before this script existed. Their policies are not safe to run twice.
const BASELINE = ['20261220000000_chess.sql', '20261220100000_chess_analyses.sql'];

if (process.env.VERCEL_ENV !== 'production') {
  console.log('migrate: skipped (not a production build)');
  process.exit(0);
}
if (!process.env.DATABASE_URL) {
  console.error('migrate: DATABASE_URL is missing in the Vercel production environment, stopping the build so the code does not go live without its tables');
  process.exit(1);
}

if (!process.env.DATABASE_CA) {
  console.error('migrate: DATABASE_CA is missing (Supabase > Database settings > SSL certificate, the PEM text), stopping the build');
  process.exit(1);
}

// Verified TLS: the URL carries the database password, it must never travel in clear or to an impostor.
const ssl = { ca: process.env.DATABASE_CA.replace(/\\n/g, '\n'), rejectUnauthorized: true };
const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
let sql;
try {
  // Inside try: a malformed URL throws, and the uncaught dump would print it with the password.
  sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, ssl, onnotice: () => {} });
  // One transaction: if any file fails nothing is applied and the build stops.
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('chess_migrations'))`; // two builds at once wait in line
    await tx`create table if not exists public.chess_migrations (name text primary key, applied_at timestamptz not null default now())`;
    await tx`alter table public.chess_migrations enable row level security`; // no policies: only the server role reads it
    await tx`insert into public.chess_migrations (name) select unnest(${BASELINE}::text[]) on conflict do nothing`;
    const done = new Set((await tx`select name from public.chess_migrations`).map((r) => r.name));
    for (const f of files.filter((f) => !done.has(f))) {
      console.log(`migrate: applying ${f}`);
      await tx.unsafe(readFileSync(new URL(f, DIR), 'utf8'));
      await tx`insert into public.chess_migrations (name) values (${f})`;
    }
  });
  console.log('migrate: database up to date');
} catch (e) {
  console.error('migrate: failed, nothing applied:', e.message); // never log e itself: it can hold the URL
  process.exitCode = 1;
} finally {
  await sql?.end();
}
