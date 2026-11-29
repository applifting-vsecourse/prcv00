// Liking a quack and taking the like back (cases.md; docs/adr/0004).
// TODO: not implemented yet; likes.test.ts and QuackLikes.test.tsx say what
// these must do.

// A quack's likes as the signed-in user sees them.
export type QuackLikes = { likeCount: number; likedByMe: boolean }

// The quack was deleted (or never existed) by the time the like arrived.
export class QuackGoneError extends Error {
  constructor() {
    super("This quack was deleted")
    this.name = "QuackGoneError"
  }
}

export function likeQuack(_quackId: string): Promise<QuackLikes> {
  return Promise.reject(new Error("not implemented"))
}

export function unlikeQuack(_quackId: string): Promise<QuackLikes> {
  return Promise.reject(new Error("not implemented"))
}
