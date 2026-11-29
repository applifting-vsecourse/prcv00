#!/usr/bin/env node
// Fails when a branch removes or rewrites lines in existing tests.
//
// Adding is fine: new test files, new tests, new checks in a test. A removed
// or changed line can quietly weaken a test, so those files are listed for a
// reviewer to look at. CI runs this as an informational check that doesn't
// block the merge.
//
// Usage: node scripts/check-changed-tests.js [base-ref]   (default origin/main)
const { execFileSync } = require('child_process');

const base = process.argv[2] || 'origin/main';

const TEST_FILE = [
  /\.spec\.ts$/,
  /\.int-spec\.ts$/,
  /\.test\.tsx$/,
  /^apps\/frontend\/e2e\//,
];

// `base...HEAD` compares with the merge base, so only this branch's changes
// count. Without rename detection, a renamed test shows as removed + added.
const numstat = execFileSync(
  'git',
  ['diff', '--numstat', '--no-renames', `${base}...HEAD`],
  { encoding: 'utf8' },
);

const touched = numstat
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [added, removed, file] = line.split('\t');
    // Binary files show "-" for both counts.
    return { file, added: Number(added) || 0, removed: Number(removed) || 0 };
  })
  .filter(({ file }) => TEST_FILE.some((pattern) => pattern.test(file)));

const weakened = touched.filter(({ removed }) => removed > 0);

console.log(`Test files changed against ${base}: ${touched.length}`);
for (const { file, added, removed } of touched) {
  console.log(`  +${added} -${removed}  ${file}`);
}

if (weakened.length === 0) {
  console.log('✔  Tests were only added to.');
  process.exit(0);
}

console.error(
  `\n✖  ${weakened.length} test file(s) have removed or rewritten lines. Check that no test got weaker:`,
);
for (const { file, removed } of weakened) {
  console.error(`  ${file} (${removed} line(s) removed or rewritten)`);
}
process.exit(1);
