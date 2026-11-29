// Example unit test — the pattern to copy for your own services.
// The repository is mocked, so the test exercises the service in isolation.
import {
  InvalidReplyError,
  NotQuackAuthorError,
  Quack,
  QuackNotFoundError,
  ReplyToDeletedQuackError,
} from '@/modules/quack/domain/quack';
import { QuackRepository } from '@/modules/quack/repositories/quack.repository';
import { Identity } from '@/shared/auth/domain/identity';
import { mock } from 'jest-mock-extended';
import { QuacksService } from './quacks.service';

const viewer = { id: 'viewer-1' } as Identity;

const aQuack = (overrides: Partial<Quack> = {}): Quack => ({
  id: 'q1',
  text: 'quack quack',
  mood: null,
  userId: 'u1',
  createdAt: new Date('2026-01-01T12:00:00Z'),
  updatedAt: new Date('2026-01-01T12:00:00Z'),
  user: { id: 'u1', name: 'Caffeinated Duck', username: 'CaffeinatedDuck' },
  poll: null,
  isDeleted: false,
  parentId: null,
  root: null,
  replyTo: null,
  replyCount: 0,
  likeCount: 0,
  likedByMe: false,
  ...overrides,
});

describe('QuacksService', () => {
  it('returns quacks from the repository', async () => {
    const quacks = [aQuack()];
    const repository = mock<QuackRepository>();
    repository.getQuacks.mockResolvedValue(quacks);

    const service = new QuacksService(repository);

    await expect(service.getQuacks(viewer)).resolves.toEqual(quacks);
    expect(repository.getQuacks).toHaveBeenCalledTimes(1);
    // The viewer decides which poll vote is "mine"; nobody else's is loaded.
    expect(repository.getQuacks).toHaveBeenCalledWith({
      search: undefined,
      viewerId: 'viewer-1',
    });
  });

  it.each([
    ['duck', 'duck'],
    ['  duck  ', 'duck'],
    ['@alice', 'alice'],
    ['@@alice', '@alice'],
    ['pond duck', 'pond duck'],
  ])('searches for %j as %j', async (input, expected) => {
    const repository = mock<QuackRepository>();
    repository.getQuacks.mockResolvedValue([]);

    await new QuacksService(repository).getQuacks(viewer, { search: input });

    expect(repository.getQuacks).toHaveBeenCalledWith({
      search: expected,
      viewerId: 'viewer-1',
    });
  });

  it("limits the feed to the viewer's own quacks, also while searching", async () => {
    const repository = mock<QuackRepository>();
    repository.getQuacks.mockResolvedValue([]);

    await new QuacksService(repository).getQuacks(viewer, {
      search: 'duck',
      mine: true,
    });

    // "Mine" is the session's user — there is no way to ask for someone else's.
    expect(repository.getQuacks).toHaveBeenCalledWith({
      search: 'duck',
      viewerId: 'viewer-1',
      authorId: 'viewer-1',
    });
  });

  it('shows everyone when mine is false', async () => {
    const repository = mock<QuackRepository>();
    repository.getQuacks.mockResolvedValue([]);

    await new QuacksService(repository).getQuacks(viewer, { mine: false });

    expect(repository.getQuacks.mock.calls[0][0].authorId).toBeUndefined();
  });

  it.each(['', '   ', '@', ' @ '])(
    'treats %j as no search (full feed)',
    async (input) => {
      const repository = mock<QuackRepository>();
      repository.getQuacks.mockResolvedValue([]);

      await new QuacksService(repository).getQuacks(viewer, { search: input });

      expect(repository.getQuacks).toHaveBeenCalledWith({
        search: undefined,
        viewerId: 'viewer-1',
      });
    },
  );

  it('creates a quack owned by the signed-in user', async () => {
    const created = aQuack({ id: 'q2', text: 'hello' });
    const repository = mock<QuackRepository>();
    repository.createQuack.mockResolvedValue(created);

    const service = new QuacksService(repository);
    const user = { id: 'u1' } as Identity;

    await expect(
      service.createQuack(user, { text: 'hello', mood: null, poll: null }),
    ).resolves.toEqual(created);
    // the author comes from the session, not from the caller's payload
    expect(repository.createQuack).toHaveBeenCalledWith({
      text: 'hello',
      mood: null,
      poll: null,
      userId: 'u1',
      hashtags: [],
    });
  });

  it('passes the chosen mood through to the repository', async () => {
    const created = aQuack({ id: 'q3', text: 'grr', mood: 'angry' });
    const repository = mock<QuackRepository>();
    repository.createQuack.mockResolvedValue(created);

    const service = new QuacksService(repository);
    const user = { id: 'u1' } as Identity;

    await expect(
      service.createQuack(user, { text: 'grr', mood: 'angry', poll: null }),
    ).resolves.toEqual(created);
    expect(repository.createQuack).toHaveBeenCalledWith({
      text: 'grr',
      mood: 'angry',
      poll: null,
      userId: 'u1',
      hashtags: [],
    });
  });

  it('passes the answers of a question through, in order', async () => {
    const repository = mock<QuackRepository>();
    repository.createQuack.mockResolvedValue(aQuack());

    await new QuacksService(repository).createQuack({ id: 'u1' } as Identity, {
      text: 'Lunch?',
      mood: null,
      poll: { options: ['Pizza', 'Sushi'] },
    });

    expect(repository.createQuack).toHaveBeenCalledWith({
      text: 'Lunch?',
      mood: null,
      poll: { options: ['Pizza', 'Sushi'] },
      userId: 'u1',
      hashtags: [],
    });
  });

  it('stores the hashtags read from the text', async () => {
    const repository = mock<QuackRepository>();
    repository.createQuack.mockResolvedValue(aQuack());

    await new QuacksService(repository).createQuack({ id: 'u1' } as Identity, {
      text: 'Exam done #VSE #pond #vse',
      mood: null,
      poll: null,
    });

    expect(repository.createQuack.mock.calls[0][0].hashtags).toEqual([
      'vse',
      'pond',
    ]);
  });

  describe('replies', () => {
    const author = { id: 'u2' } as Identity;

    it('creates a reply owned by the signed-in user, with its hashtags', async () => {
      const repository = mock<QuackRepository>();
      const reply = aQuack({ id: 'r1', parentId: 'q1' });
      repository.createReply.mockResolvedValue(reply);

      await expect(
        new QuacksService(repository).createQuack(author, {
          text: 'Agreed #pond',
          mood: null,
          poll: null,
          parentId: 'q1',
        }),
      ).resolves.toBe(reply);
      expect(repository.createReply).toHaveBeenCalledWith({
        parentId: 'q1',
        text: 'Agreed #pond',
        userId: 'u2',
        hashtags: ['pond'],
      });
      expect(repository.createQuack).not.toHaveBeenCalled();
    });

    it.each([
      ['a mood', { mood: 'happy' as const, poll: null }],
      ['a poll', { mood: null, poll: { options: ['a', 'b'] } }],
    ])('refuses a reply with %s and stores nothing', async (_label, extra) => {
      const repository = mock<QuackRepository>();

      await expect(
        new QuacksService(repository).createQuack(author, {
          text: 'Agreed',
          parentId: 'q1',
          ...extra,
        }),
      ).rejects.toBeInstanceOf(InvalidReplyError);
      expect(repository.createReply).not.toHaveBeenCalled();
      expect(repository.createQuack).not.toHaveBeenCalled();
    });

    it('lets the repository refuse a reply to a deleted quack', async () => {
      const repository = mock<QuackRepository>();
      repository.createReply.mockRejectedValue(new ReplyToDeletedQuackError());

      await expect(
        new QuacksService(repository).createQuack(author, {
          text: 'Agreed',
          mood: null,
          poll: null,
          parentId: 'q1',
        }),
      ).rejects.toBeInstanceOf(ReplyToDeletedQuackError);
    });

    it('reads a conversation for the viewer', async () => {
      const repository = mock<QuackRepository>();
      const conversation = [aQuack(), aQuack({ id: 'r1', parentId: 'q1' })];
      repository.getConversation.mockResolvedValue(conversation);

      await expect(
        new QuacksService(repository).getConversation(viewer, 'r1'),
      ).resolves.toBe(conversation);
      expect(repository.getConversation).toHaveBeenCalledWith('r1', 'viewer-1');
    });
  });

  describe('hashtag filter', () => {
    it.each([
      ['vse', 'vse'],
      ['#vse', 'vse'],
      ['VSE', 'vse'],
      ['  #Čeština ', 'čeština'],
    ])('filters by %j as %j', async (input, expected) => {
      const repository = mock<QuackRepository>();
      repository.getQuacks.mockResolvedValue([]);

      await new QuacksService(repository).getQuacks(viewer, { tag: input });

      expect(repository.getQuacks.mock.calls[0][0].hashtag).toBe(expected);
    });

    it.each([undefined, '', '#', '  '])(
      'treats %j as no hashtag filter',
      async (input) => {
        const repository = mock<QuackRepository>();
        repository.getQuacks.mockResolvedValue([]);

        await new QuacksService(repository).getQuacks(viewer, { tag: input });

        expect(repository.getQuacks.mock.calls[0][0].hashtag).toBeUndefined();
      },
    );

    it('combines with the search and Mine', async () => {
      const repository = mock<QuackRepository>();
      repository.getQuacks.mockResolvedValue([]);

      await new QuacksService(repository).getQuacks(viewer, {
        search: 'exam',
        mine: true,
        tag: 'vse',
      });

      expect(repository.getQuacks).toHaveBeenCalledWith({
        search: 'exam',
        viewerId: 'viewer-1',
        authorId: 'viewer-1',
        hashtag: 'vse',
      });
    });
  });

  describe('deleteQuack', () => {
    const author = { id: 'u1' } as Identity;

    it("deletes the author's own quack, scoped to the author", async () => {
      const repository = mock<QuackRepository>();
      repository.findAuthorId.mockResolvedValue('u1');
      repository.deleteQuack.mockResolvedValue(true);

      await expect(
        new QuacksService(repository).deleteQuack(author, 'q1'),
      ).resolves.toBeUndefined();
      // the delete itself names the caller, not just the check before it
      expect(repository.deleteQuack).toHaveBeenCalledWith('q1', 'u1');
    });

    it("refuses someone else's quack and deletes nothing", async () => {
      const repository = mock<QuackRepository>();
      repository.findAuthorId.mockResolvedValue('someone-else');

      await expect(
        new QuacksService(repository).deleteQuack(author, 'q1'),
      ).rejects.toBeInstanceOf(NotQuackAuthorError);
      expect(repository.deleteQuack).not.toHaveBeenCalled();
    });

    it("lets an admin delete someone else's quack, scoped to its author", async () => {
      const admin = { id: 'admin-1', role: 'admin' } as Identity;
      const repository = mock<QuackRepository>();
      repository.findAuthorId.mockResolvedValue('u1');
      repository.deleteQuack.mockResolvedValue(true);

      await expect(
        new QuacksService(repository).deleteQuack(admin, 'q1'),
      ).resolves.toBeUndefined();
      expect(repository.deleteQuack).toHaveBeenCalledWith('q1', 'u1');
    });

    it('lets an admin delete their own quack', async () => {
      const admin = { id: 'admin-1', role: 'admin' } as Identity;
      const repository = mock<QuackRepository>();
      repository.findAuthorId.mockResolvedValue('admin-1');
      repository.deleteQuack.mockResolvedValue(true);

      await new QuacksService(repository).deleteQuack(admin, 'q1');

      expect(repository.deleteQuack).toHaveBeenCalledWith('q1', 'admin-1');
    });

    it("refuses someone else's quack to a user who is not an admin", async () => {
      const user = { id: 'u2', role: 'user' } as Identity;
      const repository = mock<QuackRepository>();
      repository.findAuthorId.mockResolvedValue('u1');

      await expect(
        new QuacksService(repository).deleteQuack(user, 'q1'),
      ).rejects.toBeInstanceOf(NotQuackAuthorError);
      expect(repository.deleteQuack).not.toHaveBeenCalled();
    });

    it('reports a quack that does not exist', async () => {
      const repository = mock<QuackRepository>();
      repository.findAuthorId.mockResolvedValue(null);

      await expect(
        new QuacksService(repository).deleteQuack(author, 'missing'),
      ).rejects.toBeInstanceOf(QuackNotFoundError);
      expect(repository.deleteQuack).not.toHaveBeenCalled();
    });

    it('reports a quack deleted meanwhile (e.g. from another tab)', async () => {
      const repository = mock<QuackRepository>();
      repository.findAuthorId.mockResolvedValue('u1');
      repository.deleteQuack.mockResolvedValue(false);

      await expect(
        new QuacksService(repository).deleteQuack(author, 'q1'),
      ).rejects.toBeInstanceOf(QuackNotFoundError);
    });
  });
});

// Likes (cases.md R1, R3, R6). The person who likes is always the session's
// user; the rules about deleted and missing quacks live in the repository.
describe('QuacksService likes', () => {
  const alice = { id: 'alice', role: 'user' } as Identity;

  it("R1: likes the quack as the session's user and answers with its likes", async () => {
    const repository = mock<QuackRepository>();
    repository.likeQuack.mockResolvedValue({ likeCount: 1, likedByMe: true });

    await expect(
      new QuacksService(repository).likeQuack(alice, 'q1'),
    ).resolves.toEqual({ likeCount: 1, likedByMe: true });
    expect(repository.likeQuack).toHaveBeenCalledWith('q1', 'alice');
  });

  it("R3: takes back the session's user's like and answers with its likes", async () => {
    const repository = mock<QuackRepository>();
    repository.unlikeQuack.mockResolvedValue({
      likeCount: 0,
      likedByMe: false,
    });

    await expect(
      new QuacksService(repository).unlikeQuack(alice, 'q1'),
    ).resolves.toEqual({ likeCount: 0, likedByMe: false });
    expect(repository.unlikeQuack).toHaveBeenCalledWith('q1', 'alice');
  });

  it('R6: does not ask who wrote the quack: my own quack can be liked too', async () => {
    const repository = mock<QuackRepository>();
    repository.findAuthorId.mockResolvedValue('alice');
    repository.likeQuack.mockResolvedValue({ likeCount: 1, likedByMe: true });

    await expect(
      new QuacksService(repository).likeQuack(alice, 'q1'),
    ).resolves.toEqual({ likeCount: 1, likedByMe: true });
  });
});
