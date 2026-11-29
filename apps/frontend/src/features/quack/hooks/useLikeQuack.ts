import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query"

import { likeQuack, QuackGoneError, unlikeQuack, type QuackLikes } from "@/features/quack/api/likes"
import { quackKeys } from "@/features/quack/api/quackKeys"
import type { Quack } from "@/features/quack/api/quackSchemas"
import type { QuacksData } from "@/features/quack/api/quacksQueryOptions"

const withLikes = (quacks: Quack[], quackId: string, update: (quack: Quack) => QuackLikes) =>
  quacks.map((quack) => (quack.id === quackId ? { ...quack, ...update(quack) } : quack))

// The same quack can sit in several cached lists (All, Mine, searches) and in
// its conversation, and shows the same likes in all of them (docs/adr/0004).
function setLikesInCache(
  queryClient: QueryClient,
  quackId: string,
  update: (quack: Quack) => QuackLikes,
) {
  queryClient.setQueriesData<QuacksData>({ queryKey: quackKeys.lists() }, (data) =>
    data ? { ...data, quacks: withLikes(data.quacks, quackId, update) } : data,
  )
  queryClient.setQueriesData<Quack[] | null>({ queryKey: quackKeys.conversations() }, (quacks) =>
    quacks ? withLikes(quacks, quackId, update) : quacks,
  )
}

// What the server will make of it: liking a quack I already like (or taking
// back a like I don't have) changes nothing, as on the server.
const applyLike = (quack: Quack, shouldLike: boolean): QuackLikes =>
  quack.likedByMe === shouldLike
    ? { likeCount: quack.likeCount, likedByMe: shouldLike }
    : { likeCount: Math.max(0, quack.likeCount + (shouldLike ? 1 : -1)), likedByMe: shouldLike }

export const likeErrorMessage = (error: Error, shouldLike: boolean) => {
  if (error instanceof QuackGoneError) return error.message
  return shouldLike
    ? "Your like wasn't saved. Try again."
    : "Taking your like back wasn't saved. Try again."
}

const likeKey = (quackId: string) => ["quack-like", quackId] as const

// shouldLike: true to like the quack, false to take the like back.
// onMessage: told what went wrong, or null when a new click starts. It is a
// hook option, not a per-call callback, so it is still told when the quack
// has already left the list (deleted meanwhile).
export function useLikeQuack(quackId: string, onMessage?: (message: string | null) => void) {
  const queryClient = useQueryClient()
  // Callbacks run while their own mutation still counts as pending, so 1 means
  // "no later click on this quack is waiting".
  const isLastLike = () => queryClient.isMutating({ mutationKey: likeKey(quackId) }) === 1

  return useMutation({
    mutationKey: likeKey(quackId),
    // One at a time per quack, in click order, so the last click wins on the
    // server too. onMutate still runs at once for every click.
    scope: { id: `quack-like:${quackId}` },
    mutationFn: (shouldLike: boolean) => (shouldLike ? likeQuack(quackId) : unlikeQuack(quackId)),
    onMutate: async (shouldLike) => {
      onMessage?.(null)
      await queryClient.cancelQueries({ queryKey: quackKeys.all() })
      const snapshot = queryClient.getQueriesData({ queryKey: quackKeys.all() })
      setLikesInCache(queryClient, quackId, (quack) => applyLike(quack, shouldLike))
      return { snapshot }
    },
    onError: (error, shouldLike, context) => {
      // Back to how it was before this click. If a later click is queued, its
      // own result (or the refetch below) decides what is shown instead.
      if (context && isLastLike()) {
        for (const [queryKey, data] of context.snapshot) queryClient.setQueryData(queryKey, data)
      }
      onMessage?.(likeErrorMessage(error, shouldLike))
    },
    onSuccess: (likes) => {
      if (isLastLike()) setLikesInCache(queryClient, quackId, () => likes)
    },
    // Also brings in other people's likes, and drops a quack that was deleted.
    // After an earlier click it would overwrite a later click's optimistic
    // state, so only the last one refetches.
    onSettled: async () => {
      if (isLastLike()) await queryClient.invalidateQueries({ queryKey: quackKeys.all() })
    },
  })
}
