import { testEnv } from './test-env';

// Runs in every test file before any module is loaded, so PrismaService and
// Config see the test database and secrets.
Object.assign(process.env, testEnv());
