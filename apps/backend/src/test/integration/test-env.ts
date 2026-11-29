// Integration tests run against their own database, never the dev one: every
// test wipes it. Locally that is `quacker_test` in the Docker Postgres from
// `pnpm dev`; CI points TEST_DATABASE_URL at its Postgres service.
const DEFAULT_TEST_DATABASE_URL =
  'postgresql://quacker:quacker@localhost:5433/quacker_test';

export const TEST_FRONTEND_URL = 'http://localhost:3050';

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  const database = new URL(url).pathname.slice(1);
  // A guard against a copied dev URL: the tests truncate every table.
  if (!database.endsWith('_test')) {
    throw new Error(
      `Integration tests wipe their database, so its name must end in "_test" (got "${database}").`,
    );
  }
  return url;
}

/** The environment the app under test reads; nothing comes from `.env`. */
export function testEnv(): Record<string, string> {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    BETTER_AUTH_SECRET: 'integration-test-secret',
    SUPERADMIN_EMAIL: 'admin@example.com',
    SUPERADMIN_PASSWORD: 'adminpassword',
    BACKEND_URL: 'http://localhost:4050',
    FRONTEND_URL: TEST_FRONTEND_URL,
    // No mail provider: emails go to the console adapter.
    RESEND_API_KEY: '',
    SMTP_HOST: '',
  };
}
