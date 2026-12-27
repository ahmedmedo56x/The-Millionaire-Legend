#!/usr/bin/env node
/* Rebuild data/bank-manifest.json from the .qs files in data/questions.
 * The manifest contains counts/checksums only — never question text.
 * Source of truth for the bundled bank remains app/src/main/assets/www/data/questions.
 * Run from the project root: node admin/scripts/build-bank-manifest.mjs
 */
import { readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const admin = resolve(here, '..');
const require = createRequire(import.meta.url);
const Core = require(join(admin, 'admin-core.js'));

const dir = join(admin, 'data', 'questions');
const files = readdirSync(dir).filter((f) => /\.qs$/i.test(f)).sort();
if (!files.length) {
  console.error('No .qs files found in', dir);
  process.exit(1);
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const categories = new Map();
const levels = new Map();
const fileRows = [];
let total = 0;
let skipped = 0;
let malformed = 0;
const combined = createHash('sha256');

for (const name of files) {
  const buf = readFileSync(join(dir, name));
  combined.update(buf);
  const parsed = Core.parseQS(buf.toString('utf8'));
  const records = parsed.records;
  total += records.length;
  skipped += parsed.skipped.length;
  malformed += records.filter((q) => q.unterminated).length;
  for (const q of records) {
    categories.set(q.category, (categories.get(q.category) || 0) + 1);
    levels.set(q.difficulty, (levels.get(q.difficulty) || 0) + 1);
  }
  const header = {};
  const text = buf.toString('utf8');
  for (const line of text.split(/\r?\n/)) {
    const m = /^!([a-zA-Z]+)=(.*)$/.exec(line);
    if (m) header[m[1]] = m[2];
    if (line.startsWith('@Q')) break;
  }
  fileRows.push({
    file: name,
    bytes: statSync(join(dir, name)).size,
    sha256: sha(buf),
    count: records.length,
    version: header.version || '',
    bankName: header.name || '',
    generated: header.created || header.generated || '',
  });
}

const manifest = {
  schema: 1,
  bankVersion: '0.8.5',
  generatedAt: new Date().toISOString(),
  source: 'app/src/main/assets/www/data/questions (synced copy in admin/data/questions)',
  total,
  skipped,
  malformed,
  sha256: combined.digest('hex'),
  files: fileRows,
  categories: [...categories.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar')),
  difficulties: [...levels.entries()].map(([name, count]) => ({ name, count })),
};

const out = join(admin, 'data', 'bank-manifest.json');
writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
console.log(`wrote ${out}`);
console.log(`files=${files.length} total=${total} skipped=${skipped} malformed=${malformed}`);
console.log(`categories=${manifest.categories.length} levels=${manifest.difficulties.length} sha256=${manifest.sha256}`);
