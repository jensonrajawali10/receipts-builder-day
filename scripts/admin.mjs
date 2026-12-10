// Receipts: talk to the live database through the admin functions
// (supabase/admin.sql and supabase/admin_run.sql). No dependencies.
//
//   node scripts/admin.mjs ping              is the admin door installed and does the secret work?
//   node scripts/admin.mjs run <file.sql>    run every statement in a SQL file, in order
//
// The publishable key comes from config.js, the admin secret from the
// git-ignored .env file. The secret is never printed.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_URL = 'https://clbbocwnjdkobipwdidu.supabase.co';

function settings() {
  const config = readFileSync(join(ROOT, 'config.js'), 'utf8');
  const url = config.match(/url:\s*['"]([^'"]+)['"]/)?.[1] ?? DEFAULT_URL;
  const key = config.match(/key:\s*['"]([^'"]+)['"]/)?.[1];
  if (!key) throw new Error('No publishable key found in config.js');
  let env = '';
  try {
    env = readFileSync(join(ROOT, '.env'), 'utf8');
  } catch {
    throw new Error('No .env file: it must hold RECEIPTS_ADMIN_SECRET');
  }
  const secret = env.match(/^RECEIPTS_ADMIN_SECRET=(.+?)\s*$/m)?.[1];
  if (!secret) throw new Error('RECEIPTS_ADMIN_SECRET is missing from .env');
  return { url, key, secret };
}

// Call one of the admin functions. The secret is added here.
export async function rpc(fn, body = {}) {
  const { url, key, secret } = settings();
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret, ...body }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${fn} failed: HTTP ${res.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

// Run one SQL statement on the live database.
export const adminRun = (statement) => rpc('admin_run', { statement });

// Split a SQL file into statements. Understands '...' strings, $$...$$ and
// $tag$...$tag$ bodies, -- and /* */ comments.
export function splitSql(text) {
  const out = [];
  const dollar = /\$[A-Za-z_]*\$/y;
  let cur = '';
  let hasCode = false;
  let i = 0;
  const take = (j) => {
    cur += text.slice(i, j);
    i = j;
  };
  while (i < text.length) {
    if (text.startsWith('--', i)) {
      const end = text.indexOf('\n', i);
      take(end === -1 ? text.length : end);
      continue;
    }
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      take(end === -1 ? text.length : end + 2);
      continue;
    }
    if (text[i] === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'") {
          if (text[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      take(j + 1);
      hasCode = true;
      continue;
    }
    dollar.lastIndex = i;
    const tag = dollar.exec(text)?.[0];
    if (tag) {
      const end = text.indexOf(tag, i + tag.length);
      take(end === -1 ? text.length : end + tag.length);
      hasCode = true;
      continue;
    }
    if (text[i] === ';') {
      if (hasCode) out.push(cur.trim());
      cur = '';
      hasCode = false;
      i++;
      continue;
    }
    if (!/\s/.test(text[i])) hasCode = true;
    cur += text[i];
    i++;
  }
  if (hasCode && cur.trim()) out.push(cur.trim());
  return out;
}

// Run every statement of a SQL file, in order, stopping at the first error.
export async function runFile(path) {
  const statements = splitSql(readFileSync(path, 'utf8'));
  for (const [n, statement] of statements.entries()) {
    await adminRun(statement);
    const firstLine = statement.split('\n').find((l) => l.trim() && !l.trim().startsWith('--')) ?? '';
    console.log(`  ${n + 1}/${statements.length} ok: ${firstLine.trim().slice(0, 70)}`);
  }
  return statements.length;
}

if (basename(process.argv[1] ?? '') === 'admin.mjs') {
  const [command, file] = process.argv.slice(2);
  try {
    if (command === 'ping') {
      await adminRun('select 1');
      console.log('Admin door is installed and the secret works.');
    } else if (command === 'run' && file) {
      const n = await runFile(file);
      await adminRun("notify pgrst, 'reload schema'");
      console.log(`Ran ${n} statements from ${file}.`);
    } else {
      console.log('Usage: node scripts/admin.mjs ping | run <file.sql>');
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
