# ADR 0004: Likes are rows in a `quack_like` table, counted when read

## Status

Accepted, 2026-11-29. From the likes refinement ([cases](../../cases.md)). Implemented 2026-11-29.

## Context

The product owner wants a like button and a like count on every quack: "Everyone can like a quack only once, and take the like back." While refining the cases we agreed that:

- any quack can be liked, the author's own and replies included;
- the count and "liked by me" (the highlighted button) are the same on every page the quack appears on: All, Mine, search, a hashtag, the conversation;
- liking twice, a double click, or two tabs never count a person twice, and taking back a like that isn't there changes nothing (cases R2, R4, A3, A4, A6);
- a deleted quack kept as an empty marker ([ADR 0002](0002-deleted-quack-with-replies-becomes-placeholder.md)) has no likes and can't be liked (R8, R10, A10, A12);
- counts don't update live, and sorting by likes is out of scope.

So we have to store _who_ liked _what_: "only once" and "highlighted for me" both need it. The open question is whether the count is computed from those rows or also stored on the quack.

The app already does both halves of this. `PollVote` keeps "one per person" with a composite primary key `@@id([pollId, userId])`, and the feed's reply count is a Prisma `_count` computed in `quackInclude` on every read.

## Decision

A new model `QuackLike`, mapped to `quack_like`:

- `quackId` (relation to `Quack`, `onDelete: Cascade`), `userId` (relation to `User`, `onDelete: Cascade`, as for poll votes), `createdAt`.
- **`@@id([quackId, userId])`.** The database itself refuses a second like from the same person, so this also holds for two requests that arrive at the same moment. The key's leading `quackId` is also the index the count uses.
- **The count is computed on read**: `likeCount` is a `_count` of `likes` in `quackInclude`, next to the reply count. `likedByMe` comes from the viewer's own row, `likes: { where: { userId: viewerId } }`, the same way poll votes give "which answer did I pick".
- **Writes are idempotent.** A like inserts the row only if it is missing (`createMany` with `skipDuplicates`, i.e. `ON CONFLICT DO NOTHING`), and taking it back is a `deleteMany` on `(quackId, userId)`. Repeating either one changes nothing and still succeeds.
- **Likes are content, and a placeholder has none.** `deleteQuack` deletes the quack's likes in the same transaction that turns it into a placeholder. A quack deleted outright takes its likes with it through the cascade.
- **A like can't land on a placeholder.** The like write locks the quack row (`FOR SHARE`) and refuses if it is missing or has `deletedAt` set. `deleteQuack` already locks the row `FOR UPDATE`, so a like and a delete of the same quack run one after the other, and the like sees the deletion. Likes of the same quack don't block each other.

## Considered options

1. **`quack_like` table, count on read (chosen).** The rows are the only source of truth, so there is nothing to keep in step. "Once per person" is a database constraint rather than a check in code, and it copies the `PollVote` and reply-count patterns the team already knows. The cost is a small `COUNT` per quack on each page, served by the primary key index. That is fine for our size.
2. **A `likeCount` column on `quack` only (rejected).** It can't know who liked, so it can't stop a second like, can't take one back correctly, and can't highlight my button. It fails R2, R3, R5 and A4 outright. It would also be a dead end: who liked what is never recorded, so it can't be recovered later.
3. **The table plus a `likeCount` counter on `quack` (rejected for now).** Reads get cheaper, and sorting by likes would be ready. But the same fact is then stored twice. The counter may only move when the insert or delete really changed a row, which concurrent requests make easy to get wrong, and any bug leaves counts that drift and need a repair script. A placeholder would also have to clear the counter, and `quack_placeholder_empty_check` would have to cover it. None of this buys anything we need today. Adding the counter later is one migration that backfills it from the table, so we lose nothing by waiting.

## Consequences

- **The table is the commitment.** Once real likes exist, they are data that can't be regenerated. Adding a counter later is cheap (option 3 is one backfill). Turning likes into several reactions (❤️ 😂 …) would mean a new column and a new primary key on live data, so that is the expensive direction.
- Every read that returns quacks gets `likeCount` and `likedByMe` through `quackInclude`. A new endpoint that returns quacks has to use it too, or the "same count everywhere" cases (A14, E4) break.
- `deleteQuack` gains one more line to clear: whoever adds content to a quack also checks likes, just like the poll. `quack_placeholder_empty_check` can't enforce this, because a CHECK constraint can't look at another table. The `deleteQuack` transaction and the lock are what guarantee it, and cases R10 and A12 test it.
- Removing a user removes their likes, so counts on other people's quacks go down. This is the same rule as for poll votes.
- Both writes answer with the new `likeCount` and `likedByMe`. The frontend can then confirm the change it already showed when the button was clicked (R14–R17).
- If counting on read ever shows up as slow, the first step is option 3, not a cache: the table stays the truth and the counter is derived from it.
