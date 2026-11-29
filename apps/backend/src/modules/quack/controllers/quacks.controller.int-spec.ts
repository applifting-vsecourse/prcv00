import * as assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  createTestApp,
  resetDatabase,
  signUp,
} from '@/test/integration/test-app';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

describe('GET /api/quacks', () => {
  let app: INestApplication;

  before(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(app);
  });

  after(async () => {
    await app.close();
  });

  it('answers 401 to a signed-out visitor', async () => {
    await request(app.getHttpServer()).get('/api/quacks').expect(401);
  });

  it('answers 200 with the feed to a signed-in user', async () => {
    const cookie = await signUp(app, {
      email: 'duck@example.com',
      password: 'password1',
      name: 'Test Duck',
    });
    await request(app.getHttpServer())
      .post('/api/quacks')
      .set('Cookie', cookie)
      .send({ text: 'Hello from an integration test' })
      .expect(201);

    const response = await request(app.getHttpServer())
      .get('/api/quacks')
      .set('Cookie', cookie)
      .expect(200);

    // Exactly one: the database was emptied before this test.
    assert.deepEqual(
      response.body.map((quack: { text: string }) => quack.text),
      ['Hello from an integration test'],
    );
  });
});
