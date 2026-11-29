import * as assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  createTestApp,
  resetDatabase,
  signUp,
} from '@/test/integration/test-app';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

// Liking quacks over HTTP against the test database (cases.md, A1–A14).
// Every test starts from an empty database with three signed-up users.

type ApiQuack = {
  id: string;
  text: string | null;
  isDeleted: boolean;
  likeCount?: number;
  likedByMe?: boolean;
};

describe('Liking quacks', () => {
  let app: INestApplication;
  let alice: string[];
  let bob: string[];
  let carol: string[];

  const server = (): Parameters<typeof request>[0] => app.getHttpServer();

  const post = async (
    cookie: string[],
    body: { text: string; parentId?: string },
  ): Promise<string> => {
    const response = await request(server())
      .post('/api/quacks')
      .set('Cookie', cookie)
      .send(body)
      .expect(201);
    return (response.body as { id: string }).id;
  };

  const like = (cookie: string[], id: string): request.Test =>
    request(server()).put(`/api/quacks/${id}/like`).set('Cookie', cookie);

  const unlike = (cookie: string[], id: string): request.Test =>
    request(server()).delete(`/api/quacks/${id}/like`).set('Cookie', cookie);

  const list = async (cookie: string[], query = ''): Promise<ApiQuack[]> =>
    (
      await request(server())
        .get(`/api/quacks${query}`)
        .set('Cookie', cookie)
        .expect(200)
    ).body as ApiQuack[];

  const conversation = async (
    cookie: string[],
    id: string,
  ): Promise<ApiQuack[]> =>
    (
      await request(server())
        .get(`/api/quacks/${id}/conversation`)
        .set('Cookie', cookie)
        .expect(200)
    ).body as ApiQuack[];

  const likesOf = (
    quacks: ApiQuack[],
    id: string,
  ): Pick<ApiQuack, 'likeCount' | 'likedByMe'> => {
    const quack = quacks.find((q) => q.id === id);
    assert.ok(quack, `quack ${id} is in the list`);
    return { likeCount: quack.likeCount, likedByMe: quack.likedByMe };
  };

  before(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(app);
    alice = await signUp(app, {
      email: 'alice@example.com',
      password: 'password1',
      name: 'Alice',
    });
    bob = await signUp(app, {
      email: 'bob@example.com',
      password: 'password1',
      name: 'Bob',
    });
    carol = await signUp(app, {
      email: 'carol@example.com',
      password: 'password1',
      name: 'Carol',
    });
  });

  after(async () => {
    await app.close();
  });

  it("A1: a signed-out visitor can't like or take a like back, and nothing is stored", async () => {
    const id = await post(bob, { text: 'Bread at noon?' });

    await request(server()).put(`/api/quacks/${id}/like`).expect(401);
    await request(server()).delete(`/api/quacks/${id}/like`).expect(401);

    assert.deepEqual(likesOf(await list(bob), id), {
      likeCount: 0,
      likedByMe: false,
    });
  });

  it('A2: liking answers with 1 like, liked by me, and the feed shows the same', async () => {
    const id = await post(bob, { text: 'Bread at noon?' });

    const response = await like(alice, id).expect(200);

    assert.deepEqual(response.body, { likeCount: 1, likedByMe: true });
    assert.deepEqual(likesOf(await list(alice), id), {
      likeCount: 1,
      likedByMe: true,
    });
  });

  it('A3: liking twice still counts 1', async () => {
    const id = await post(bob, { text: 'Bread at noon?' });
    await like(alice, id).expect(200);

    const response = await like(alice, id).expect(200);

    assert.deepEqual(response.body, { likeCount: 1, likedByMe: true });
  });

  it('A4: two likes from the same person at the same moment count once', async () => {
    const id = await post(bob, { text: 'Bread at noon?' });

    const responses = await Promise.all([like(alice, id), like(alice, id)]);

    assert.deepEqual(
      responses.map((r) => r.status),
      [200, 200],
    );
    assert.deepEqual(likesOf(await list(alice), id), {
      likeCount: 1,
      likedByMe: true,
    });
  });

  it('A5: taking a like back answers with 0 likes, not liked by me, and the feed shows the same', async () => {
    const id = await post(bob, { text: 'Bread at noon?' });
    await like(alice, id).expect(200);

    const response = await unlike(alice, id).expect(200);

    assert.deepEqual(response.body, { likeCount: 0, likedByMe: false });
    assert.deepEqual(likesOf(await list(alice), id), {
      likeCount: 0,
      likedByMe: false,
    });
  });

  it("A6: taking back a like that isn't there succeeds and changes nothing", async () => {
    const id = await post(bob, { text: 'Bread at noon?' });
    await like(bob, id).expect(200);

    const response = await unlike(alice, id).expect(200);

    assert.deepEqual(response.body, { likeCount: 1, likedByMe: false });
  });

  it('A7: everyone sees the same count, and only their own like as theirs', async () => {
    const id = await post(carol, { text: 'Bread at noon?' });
    await like(alice, id).expect(200);
    await like(bob, id).expect(200);

    assert.deepEqual(likesOf(await list(carol), id), {
      likeCount: 2,
      likedByMe: false,
    });
    assert.deepEqual(likesOf(await list(alice), id), {
      likeCount: 2,
      likedByMe: true,
    });
    assert.deepEqual(likesOf(await list(bob), id), {
      likeCount: 2,
      likedByMe: true,
    });
  });

  it('A8: I can like my own quack', async () => {
    const id = await post(alice, { text: 'My own bread' });

    const response = await like(alice, id).expect(200);

    assert.deepEqual(response.body, { likeCount: 1, likedByMe: true });
  });

  it('A9: a reply can be liked; the quack it answers keeps its own count', async () => {
    const quackId = await post(alice, { text: 'Bread at noon?' });
    const replyId = await post(bob, { text: 'Count me in', parentId: quackId });

    const response = await like(alice, replyId).expect(200);

    assert.deepEqual(response.body, { likeCount: 1, likedByMe: true });
    const thread = await conversation(alice, quackId);
    assert.deepEqual(likesOf(thread, replyId), {
      likeCount: 1,
      likedByMe: true,
    });
    assert.deepEqual(likesOf(thread, quackId), {
      likeCount: 0,
      likedByMe: false,
    });
  });

  it('A10: a deleted quack kept as a marker answers 409, and the marker has no likes', async () => {
    const quackId = await post(alice, { text: 'Bread at noon?' });
    await post(bob, { text: 'Count me in', parentId: quackId });
    await request(server())
      .delete(`/api/quacks/${quackId}`)
      .set('Cookie', alice)
      .expect(204);

    await like(carol, quackId).expect(409);
    await unlike(carol, quackId).expect(409);

    const marker = (await conversation(carol, quackId)).find(
      (q) => q.id === quackId,
    );
    assert.equal(marker?.isDeleted, true);
    assert.deepEqual(likesOf(await conversation(carol, quackId), quackId), {
      likeCount: 0,
      likedByMe: false,
    });
  });

  it('A11: a quack that does not exist answers 404', async () => {
    await like(alice, 'no-such-quack').expect(404);
    await unlike(alice, 'no-such-quack').expect(404);
  });

  it('A12: deleting a liked quack with replies: 204, the marker has no likes, the reply keeps its own', async () => {
    const quackId = await post(alice, { text: 'Bread at noon?' });
    const replyId = await post(bob, { text: 'Count me in', parentId: quackId });
    await like(bob, quackId).expect(200);
    await like(carol, quackId).expect(200);
    await like(carol, replyId).expect(200);

    await request(server())
      .delete(`/api/quacks/${quackId}`)
      .set('Cookie', alice)
      .expect(204);

    const thread = await conversation(carol, quackId);
    assert.deepEqual(likesOf(thread, quackId), {
      likeCount: 0,
      likedByMe: false,
    });
    assert.deepEqual(likesOf(thread, replyId), {
      likeCount: 1,
      likedByMe: true,
    });
  });

  it("A13: deleting a liked quack without replies answers 204 and it is gone (likes don't block it)", async () => {
    const id = await post(alice, { text: 'Bread at noon?' });
    await like(bob, id).expect(200);
    await like(carol, id).expect(200);

    await request(server())
      .delete(`/api/quacks/${id}`)
      .set('Cookie', alice)
      .expect(204);

    assert.equal(
      (await list(alice)).some((q) => q.id === id),
      false,
    );
  });

  it('A14: the count and my like are the same in All, Mine, search, a hashtag and the conversation', async () => {
    const id = await post(alice, { text: 'Pond meeting #vse' });
    await like(bob, id).expect(200);
    await like(alice, id).expect(200);
    const expected = { likeCount: 2, likedByMe: true };

    assert.deepEqual(likesOf(await list(alice), id), expected);
    assert.deepEqual(likesOf(await list(alice, '?mine=true'), id), expected);
    assert.deepEqual(likesOf(await list(alice, '?q=meeting'), id), expected);
    assert.deepEqual(likesOf(await list(alice, '?tag=vse'), id), expected);
    assert.deepEqual(likesOf(await conversation(alice, id), id), expected);
  });
});
