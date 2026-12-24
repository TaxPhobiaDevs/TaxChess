// Applies new SQL files from supabase/migrations to the production database during the Vercel build,
// so the database is updated before the new code goes live. Needs DATABASE_URL, or POSTGRES_URL as set by the Supabase-Vercel integration (pooler, works with one transaction).
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const DIR = new URL('../supabase/migrations/', import.meta.url);
// Applied by hand before this script existed. Their policies are not safe to run twice.
const BASELINE = ['20261220000000_chess.sql', '20261220100000_chess_analyses.sql'];

if (process.env.VERCEL_ENV !== 'production') {
  console.log('migrate: skipped (not a production build)');
  process.exit(0);
}
const URL_DB = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!URL_DB) {
  console.error('migrate: DATABASE_URL / POSTGRES_URL is missing in the Vercel production environment, stopping the build so the code does not go live without its tables');
  process.exit(1);
}

// Verified TLS: the URL carries the database password, it must never travel in clear or to an impostor.
// Supabase Root 2021 CA (public, sha256 80:70:25:AD...CA:FA, expires 2031-04-26).
// Inline, not a .pem file: the global gitignore drops *.pem.
const SUPABASE_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----
`;
const ssl = { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true };
const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
let sql;
try {
  // Inside try: a malformed URL throws, and the uncaught dump would print it with the password.
  sql = postgres(URL_DB, { max: 1, prepare: false, ssl, onnotice: () => {} });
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
