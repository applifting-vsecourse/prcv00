import { z } from "zod"

import { api, HTTPError } from "@/lib/api-client"

// Liking a quack and taking the like back (cases.md; docs/adr/0004).

// A quack's likes as the signed-in user sees them.
export const quackLikesSchema = z.object({
  likeCount: z.number().int().nonnegative(),
  likedByMe: z.boolean(),
})

export type QuackLikes = z.infer<typeof quackLikesSchema>

// The quack was deleted (or never existed) by the time the like arrived.
export class QuackGoneError extends Error {
  constructor() {
    super("This quack was deleted")
    this.name = "QuackGoneError"
  }
}

const likePath = (quackId: string) => `quacks/${encodeURIComponent(quackId)}/like`

// 404: deleted outright; 409: kept as an empty placeholder. To the person
// liking it, both mean the quack is gone.
const isGone = (error: unknown) =>
  error instanceof HTTPError && (error.response.status === 404 || error.response.status === 409)

async function request(send: () => Promise<unknown>): Promise<QuackLikes> {
  try {
    return quackLikesSchema.parse(await send())
  } catch (error) {
    throw isGone(error) ? new QuackGoneError() : error
  }
}

export const likeQuack = (quackId: string): Promise<QuackLikes> =>
  request(() => api.put(likePath(quackId)).json())

export const unlikeQuack = (quackId: string): Promise<QuackLikes> =>
  request(() => api.delete(likePath(quackId)).json())
