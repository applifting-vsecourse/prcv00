import { AppModule } from '@/app.module';
import { configureApp } from '@/app.setup';
import { EmailService } from '@/core/email/interfaces/email-service.interface';
import { PrismaService } from '@/core/prisma/prisma.service';
import { ConsoleLogger, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { TEST_FRONTEND_URL } from './test-env';

/** The whole app, wired as in `main.ts`, without listening on a port. */
export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .setLogger(new ConsoleLogger({ logLevels: ['error'] }))
    // Sign-up sends a verification e-mail; tests don't need it in the log.
    .overrideProvider('EmailService')
    .useValue({
      sendEmail: async (): Promise<void> => undefined,
    } satisfies EmailService)
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

/** Empties every table except Prisma's migration history. */
export async function resetDatabase(app: INestApplication): Promise<void> {
  const prisma = app.get(PrismaService);
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  // Names come from the catalog, not from user input.
  const list = tables.map(({ tablename }) => `"public"."${tablename}"`);
  await prisma.$executeRawUnsafe(`TRUNCATE ${list.join(', ')} CASCADE`);
}

type SignUp = { email: string; password: string; name: string };

/**
 * Signs a new user up through the real BetterAuth endpoint and returns the
 * session cookie, to be sent with `.set('Cookie', cookie)`.
 */
export async function signUp(
  app: INestApplication,
  user: SignUp,
): Promise<string[]> {
  const response = await request(app.getHttpServer())
    .post('/api/auth/sign-up/email')
    // BetterAuth only accepts requests from trusted origins, as a browser sends.
    .set('Origin', TEST_FRONTEND_URL)
    .send(user)
    .expect(200);
  const cookie = response.get('Set-Cookie');
  if (!cookie) throw new Error('Sign-up returned no session cookie');
  return cookie;
}
