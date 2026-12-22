#!/usr/bin/env node
/**
 * Regression test for the Dependabot rules and the shared review workflow version in
 * `scripts/ci/validate-workflows.mjs`.
 *
 * An npm entry without `target-branch` is allowed only when it is limited to security updates
 * (`open-pull-requests-limit: 0`). Widening that exception by accident would be silent: the
 * validator would stay green while Dependabot opens version updates against `prod`.
 *
 * Each case copies this repository's `.github` into a temp dir, rewrites `dependabot.yml`
 * there, and runs the real script against it with `--repo`.
 *
 * Usage: npm run test:ci-scripts
 */

import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dump, load } from 'js-yaml';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT = join(REPO_ROOT, 'scripts/ci/validate-workflows.mjs');
const REJECTED = 'every Dependabot update entry must pin';

const ENTRY = { 'package-ecosystem': 'npm', directory: '/', schedule: { interval: 'weekly' } };
const TO_DEV = { ...ENTRY, 'target-branch': 'dev' };

// [entries, or null for the committed file; whether it must pass; why]
const CASES = [
  [null, true, 'the committed dependabot.yml'],
  [[TO_DEV, { ...ENTRY, 'open-pull-requests-limit': 0 }], true, 'security updates only, limit 0'],
  [[TO_DEV, ENTRY], false, 'no target-branch and no limit'],
  [[TO_DEV, { ...ENTRY, 'open-pull-requests-limit': 5 }], false, 'no target-branch, limit 5'],
  [
    [TO_DEV, { ...ENTRY, 'target-branch': 'prod', 'open-pull-requests-limit': 0 }],
    false,
    'target-branch: prod, even with limit 0',
  ],
];

let failed = 0;
console.log('[test-ci-scripts] Dependabot rules in validate-workflows');
for (const [entries, mustPass, why] of CASES) {
  const repo = mkdtempSync(join(tmpdir(), 'validate-workflows-'));
  try {
    cpSync(join(REPO_ROOT, '.github'), join(repo, '.github'), { recursive: true });
    const file = join(repo, '.github/dependabot.yml');
    if (entries) {
      const doc = load(readFileSync(file, 'utf8'));
      writeFileSync(file, dump({ ...doc, updates: entries }));
    }
    const run = spawnSync(process.execPath, [SCRIPT, '--repo', repo], { encoding: 'utf8' });
    // A rejection has to come from this rule, not from some unrelated problem.
    const ok = mustPass ? run.status === 0 : run.status === 1 && run.stderr.includes(REJECTED);
    if (!ok) failed += 1;
    console.log(`  ${ok ? '✓' : '✗'} must ${mustPass ? 'pass' : 'fail'} — ${why}`);
    if (!ok) console.error(`      exit ${run.status}: ${(run.stderr || run.stdout).trim()}`);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

if (failed) {
  console.error(`[test-ci-scripts] ${failed}/${CASES.length} Dependabot case(s) failed`);
  process.exit(1);
}
console.log(`[test-ci-scripts] ${CASES.length}/${CASES.length} Dependabot case(s) passed`);

// The committed callers use `@v2` and pass above. Any other ref must be rejected: `v1` does not
// get security fixes any more.
const WRONG_REFS = ['v1', 'v2.2.0', 'main'];
console.log('[test-ci-scripts] shared review workflow version in validate-workflows');
for (const ref of WRONG_REFS) {
  const repo = mkdtempSync(join(tmpdir(), 'validate-workflows-'));
  try {
    cpSync(join(REPO_ROOT, '.github'), join(repo, '.github'), { recursive: true });
    const file = join(repo, '.github/workflows/claude-review.yml');
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, text.replace(/(\/claude-review\.yml)@\S+/, `$1@${ref}`));
    const run = spawnSync(process.execPath, [SCRIPT, '--repo', repo], { encoding: 'utf8' });
    const ok = run.status === 1 && run.stderr.includes(`claude-review.yml@${ref}\`)`);
    if (!ok) failed += 1;
    console.log(`  ${ok ? '✓' : '✗'} must fail — @${ref}`);
    if (!ok) console.error(`      exit ${run.status}: ${(run.stderr || run.stdout).trim()}`);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

if (failed) {
  console.error(`[test-ci-scripts] ${failed}/${WRONG_REFS.length} version case(s) failed`);
  process.exit(1);
}
