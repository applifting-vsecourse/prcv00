// Runs once per `pnpm test:int`, before any test file: brings the test
// database to the schema of our Prisma migrations (`migrate deploy` creates
// the database if it doesn't exist yet).
//
// Plain CommonJS because `node --test` loads this file itself, before
// TypeScript is available to it; the `.ts` require goes through ts-node.
const { execSync } = require('node:child_process');
const { testDatabaseUrl } = require('./test-env.ts');

exports.globalSetup = () => {
  execSync('pnpm exec prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
  });
};
