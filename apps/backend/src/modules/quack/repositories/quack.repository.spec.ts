import { PrismaService } from '@/core/prisma/prisma.service';
import {
  LikeDeletedQuackError,
  QuackNotFoundError,
  ReplyToDeletedQuackError,
} from '@/modules/quack/domain/quack';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import {
  buildListScope,
  escapeLikePattern,
  QuackRepository,
} from './quack.repository';

describe('escapeLikePattern', () => {
  it.each([
    ['duck', 'duck'],
    ['100%', '100\\%'],
    ['snake_case', 'snake\\_case'],
    ['back\\slash', 'back\\\\slash'],
  ])('escapes %j as %j', (input, expected) => {
    expect(escapeLikePattern(input)).toBe(expected);
  });
});

describe('buildListScope', () => {
  it('lists only conversation starts in the plain feed, a deleted one only while it has replies', () => {
    expect(buildListScope(false)).toEqual({
      parentId: null,
      OR: [{ deletedAt: null }, { replies: { some: {} } }],
    });
  });

  it('never finds a deleted quack in Mine, search or a hashtag, but finds replies', () => {
    expect(buildListScope(true)).toEqual({ deletedAt: null });
  });
});

// The rows the repository locks with SELECT … FOR UPDATE, in order.
type Locked = {
  id: string;
  userId: string | null;
  parentId: string | null;
  rootId: string | null;
  deletedAt: Date | null;
};
const live = (overrides: Partial<Locked> & { id: string }): Locked => ({
  userId: 'u1',
  parentId: null,
  rootId: null,
  deletedAt: null,
  ...overrides,
});
const placeholder = (overrides: Partial<Locked> & { id: string }): Locked =>
  live({ userId: null, deletedAt: new Date(), ...overrides });

// One mock serves as both the client and the transaction: the callback
// passed to $transaction gets the same object.
const setUp = (): {
  prisma: DeepMockProxy<PrismaService>;
  repository: QuackRepository;
  lockSequence: (...rows: (Locked | undefined)[]) => void;
  replySequence: (...hasReply: boolean[]) => void;
} => {
  const prisma = mockDeep<PrismaService>();
  prisma.$transaction.mockImplementation((callback: unknown) =>
    (callback as (tx: typeof prisma) => Promise<unknown>)(prisma),
  );
  const lockSequence = (...rows: (Locked | undefined)[]): void =>
    rows.forEach((row) =>
      prisma.$queryRaw.mockResolvedValueOnce(row ? [row] : []),
    );
  // findFirst answers "is there a reply under it?", in the order asked.
  const replySequence = (...hasReply: boolean[]): void =>
    hasReply.forEach((has) =>
      prisma.quack.findFirst.mockResolvedValueOnce(
        (has ? { id: 'some-reply' } : null) as never,
      ),
    );
  return {
    prisma,
    repository: new QuackRepository(prisma),
    lockSequence,
    replySequence,
  };
};

describe('QuackRepository.deleteQuack', () => {
  it('turns a quack with replies into a placeholder: content, author and poll gone, replies kept', async () => {
    const { prisma, repository, lockSequence, replySequence } = setUp();
    lockSequence(live({ id: 'q1' }));
    replySequence(true);

    await expect(repository.deleteQuack('q1', 'u1')).resolves.toBe(true);

    expect(prisma.poll.deleteMany).toHaveBeenCalledWith({
      where: { quackId: 'q1' },
    });
    expect(prisma.quack.updateMany).toHaveBeenCalledWith({
      // still scoped to the author, like the hard delete
      where: { id: 'q1', userId: 'u1' },
      data: {
        text: null,
        mood: null,
        hashtags: [],
        userId: null,
        deletedAt: expect.any(Date) as Date,
      },
    });
    expect(prisma.quack.deleteMany).not.toHaveBeenCalled();
  });

  it('deletes a quack without replies outright and stops at a live parent', async () => {
    const { prisma, repository, lockSequence, replySequence } = setUp();
    lockSequence(
      live({ id: 'r1', parentId: 'q1', rootId: 'q1' }),
      live({ id: 'q1' }),
    );
    replySequence(false);

    await expect(repository.deleteQuack('r1', 'u1')).resolves.toBe(true);

    expect(prisma.quack.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.quack.deleteMany).toHaveBeenCalledWith({
      where: { id: 'r1', userId: 'u1' },
    });
    expect(prisma.quack.updateMany).not.toHaveBeenCalled();
  });

  it('removes placeholders left with nothing under them, up the tree', async () => {
    const { prisma, repository, lockSequence, replySequence } = setUp();
    // root (live) → p1 (placeholder) → p2 (placeholder) → r1 (deleted now)
    lockSequence(
      live({ id: 'r1', parentId: 'p2', rootId: 'root' }),
      placeholder({ id: 'p2', parentId: 'p1', rootId: 'root' }),
      placeholder({ id: 'p1', parentId: 'root', rootId: 'root' }),
      live({ id: 'root' }),
    );
    replySequence(false, false, false);

    await repository.deleteQuack('r1', 'u1');

    expect(prisma.quack.deleteMany.mock.calls.map(([args]) => args)).toEqual([
      { where: { id: 'r1', userId: 'u1' } },
      { where: { id: 'p2', deletedAt: { not: null } } },
      { where: { id: 'p1', deletedAt: { not: null } } },
    ]);
  });

  it('keeps a placeholder that still has another reply', async () => {
    const { prisma, repository, lockSequence, replySequence } = setUp();
    lockSequence(
      live({ id: 'r1', parentId: 'p1', rootId: 'p1' }),
      placeholder({ id: 'p1' }),
    );
    replySequence(false, true);

    await repository.deleteQuack('r1', 'u1');

    expect(prisma.quack.deleteMany).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a quack that does not exist', undefined],
    ['a placeholder', placeholder({ id: 'q1' })],
    ["someone else's quack", live({ id: 'q1', userId: 'someone-else' })],
  ])('changes nothing for %s', async (_label, row) => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(row);

    await expect(repository.deleteQuack('q1', 'u1')).resolves.toBe(false);

    expect(prisma.quack.deleteMany).not.toHaveBeenCalled();
    expect(prisma.quack.updateMany).not.toHaveBeenCalled();
    expect(prisma.poll.deleteMany).not.toHaveBeenCalled();
  });
});

describe('QuackRepository.createReply', () => {
  const reply = { parentId: 'r1', text: 'Agreed', userId: 'u2', hashtags: [] };

  it('links a reply to its parent and to the start of the conversation', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(live({ id: 'r1', parentId: 'q1', rootId: 'q1' }));
    prisma.quack.create.mockRejectedValue(new Error('stop after the call'));

    await repository.createReply(reply).catch(() => undefined);

    expect(prisma.quack.create.mock.calls[0][0].data).toMatchObject({
      parent: { connect: { id: 'r1' } },
      root: { connect: { id: 'q1' } },
      user: { connect: { id: 'u2' } },
    });
  });

  it('starts the conversation at the parent when the parent starts one', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(live({ id: 'q1' }));
    prisma.quack.create.mockRejectedValue(new Error('stop after the call'));

    await repository
      .createReply({ ...reply, parentId: 'q1' })
      .catch(() => undefined);

    expect(prisma.quack.create.mock.calls[0][0].data).toMatchObject({
      root: { connect: { id: 'q1' } },
    });
  });

  it('refuses a reply to a deleted quack', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(placeholder({ id: 'r1', parentId: 'q1', rootId: 'q1' }));

    await expect(repository.createReply(reply)).rejects.toBeInstanceOf(
      ReplyToDeletedQuackError,
    );
    expect(prisma.quack.create).not.toHaveBeenCalled();
  });

  it('refuses a reply to a quack that does not exist', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(undefined);

    await expect(repository.createReply(reply)).rejects.toBeInstanceOf(
      QuackNotFoundError,
    );
    expect(prisma.quack.create).not.toHaveBeenCalled();
  });
});

// Likes (cases.md, rules R1–R11; docs/adr/0004). One row per person and quack;
// the count is read from the rows, never stored.
describe('QuackRepository.likeQuack', () => {
  it('R1: adds my like and answers with the new count, liked by me', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(live({ id: 'q1', userId: 'bob' }));
    prisma.quackLike.count.mockResolvedValue(1);

    await expect(repository.likeQuack('q1', 'alice')).resolves.toEqual({
      likeCount: 1,
      likedByMe: true,
    });
    expect(prisma.quackLike.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [{ quackId: 'q1', userId: 'alice' }] }),
    );
  });

  it('R2: liking twice counts once: an existing like is skipped, not added again or refused', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(live({ id: 'q1', userId: 'bob' }));
    prisma.quackLike.count.mockResolvedValue(1);

    await expect(repository.likeQuack('q1', 'alice')).resolves.toEqual({
      likeCount: 1,
      likedByMe: true,
    });
    // ON CONFLICT DO NOTHING: the primary key (quackId, userId) keeps it once.
    expect(prisma.quackLike.createMany).toHaveBeenCalledWith({
      data: [{ quackId: 'q1', userId: 'alice' }],
      skipDuplicates: true,
    });
  });

  it('R6: I can like my own quack', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(live({ id: 'q1', userId: 'alice' }));
    prisma.quackLike.count.mockResolvedValue(1);

    await expect(repository.likeQuack('q1', 'alice')).resolves.toEqual({
      likeCount: 1,
      likedByMe: true,
    });
    expect(prisma.quackLike.createMany).toHaveBeenCalledTimes(1);
  });

  it('R7: a reply can be liked, and only the reply gets the like', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(
      live({ id: 'r1', userId: 'bob', parentId: 'q1', rootId: 'q1' }),
    );
    prisma.quackLike.count.mockResolvedValue(1);

    await expect(repository.likeQuack('r1', 'alice')).resolves.toEqual({
      likeCount: 1,
      likedByMe: true,
    });
    expect(prisma.quackLike.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.quackLike.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [{ quackId: 'r1', userId: 'alice' }] }),
    );
  });

  it('R8: refuses a deleted quack kept as a placeholder, and stores nothing', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(placeholder({ id: 'q1' }));

    await expect(repository.likeQuack('q1', 'alice')).rejects.toBeInstanceOf(
      LikeDeletedQuackError,
    );
    expect(prisma.quackLike.createMany).not.toHaveBeenCalled();
  });

  it('R9: refuses a quack that does not exist', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(undefined);

    await expect(repository.likeQuack('q9', 'alice')).rejects.toBeInstanceOf(
      QuackNotFoundError,
    );
    expect(prisma.quackLike.createMany).not.toHaveBeenCalled();
  });
});

describe('QuackRepository.unlikeQuack', () => {
  it('R3: takes my like back and answers with the new count, not liked by me', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(live({ id: 'q1', userId: 'bob' }));
    prisma.quackLike.deleteMany.mockResolvedValue({ count: 1 });
    prisma.quackLike.count.mockResolvedValue(0);

    await expect(repository.unlikeQuack('q1', 'alice')).resolves.toEqual({
      likeCount: 0,
      likedByMe: false,
    });
    // Only my own like, never someone else's.
    expect(prisma.quackLike.deleteMany).toHaveBeenCalledWith({
      where: { quackId: 'q1', userId: 'alice' },
    });
  });

  it("R4: taking back a like that isn't there changes nothing and doesn't fail", async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(live({ id: 'q1', userId: 'bob' }));
    prisma.quackLike.deleteMany.mockResolvedValue({ count: 0 });
    prisma.quackLike.count.mockResolvedValue(2);

    await expect(repository.unlikeQuack('q1', 'alice')).resolves.toEqual({
      likeCount: 2,
      likedByMe: false,
    });
  });

  it('R8: refuses a deleted quack kept as a placeholder', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(placeholder({ id: 'q1' }));

    await expect(repository.unlikeQuack('q1', 'alice')).rejects.toBeInstanceOf(
      LikeDeletedQuackError,
    );
    expect(prisma.quackLike.deleteMany).not.toHaveBeenCalled();
  });

  it('R9: refuses a quack that does not exist', async () => {
    const { prisma, repository, lockSequence } = setUp();
    lockSequence(undefined);

    await expect(repository.unlikeQuack('q9', 'alice')).rejects.toBeInstanceOf(
      QuackNotFoundError,
    );
    expect(prisma.quackLike.deleteMany).not.toHaveBeenCalled();
  });
});

describe('QuackRepository likes on read', () => {
  // A quack row as Prisma returns it with quackInclude: liked by two people,
  // of whom only the viewer's own like is loaded (if there is one).
  const likedRow = (viewerLikes: { userId: string }[]): never =>
    ({
      id: 'q1',
      text: 'quack',
      mood: null,
      userId: 'bob',
      createdAt: new Date('2026-11-29T12:00:00Z'),
      updatedAt: new Date('2026-11-29T12:00:00Z'),
      deletedAt: null,
      parentId: null,
      rootId: null,
      hashtags: [],
      user: null,
      poll: null,
      parent: null,
      root: null,
      _count: { thread: 0, likes: 2 },
      likes: viewerLikes,
    }) as never;

  it("R5: everyone's likes add up, and only the viewer's own like makes it liked by me", async () => {
    const { prisma, repository } = setUp();
    prisma.quack.findMany
      .mockResolvedValueOnce([likedRow([{ userId: 'alice' }])])
      .mockResolvedValueOnce([likedRow([])]);

    const [asAlice] = await repository.getQuacks({ viewerId: 'alice' });
    const [asCarol] = await repository.getQuacks({ viewerId: 'carol' });

    expect(asAlice).toMatchObject({ likeCount: 2, likedByMe: true });
    expect(asCarol).toMatchObject({ likeCount: 2, likedByMe: false });
    // Whose like counts as "mine" comes from the viewer, nobody else.
    expect(prisma.quack.findMany.mock.calls[1][0]?.include).toMatchObject({
      likes: { where: { userId: 'carol' } },
    });
  });
});

describe('QuackRepository.deleteQuack and likes', () => {
  it('R10: making a placeholder removes its likes; replies keep theirs', async () => {
    const { prisma, repository, lockSequence, replySequence } = setUp();
    lockSequence(live({ id: 'q1' }));
    replySequence(true);

    await expect(repository.deleteQuack('q1', 'u1')).resolves.toBe(true);

    expect(prisma.quackLike.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.quackLike.deleteMany).toHaveBeenCalledWith({
      where: { quackId: 'q1' },
    });
  });

  it('R11: deleting a quack without replies leaves its likes to the cascade and succeeds', async () => {
    const { prisma, repository, lockSequence, replySequence } = setUp();
    lockSequence(live({ id: 'q1' }));
    replySequence(false);

    await expect(repository.deleteQuack('q1', 'u1')).resolves.toBe(true);

    expect(prisma.quack.deleteMany).toHaveBeenCalledWith({
      where: { id: 'q1', userId: 'u1' },
    });
  });
});
