import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CONVERSATION_START } from "@/test/quackFixtures"

import { quackKeys } from "@/features/quack/api/quackKeys"
import type { Quack } from "@/features/quack/api/quackSchemas"
import type { QuacksData } from "@/features/quack/api/quacksQueryOptions"
import { QuackList } from "@/features/quack/components/QuackList"

// The like button on a quack (cases.md, rules R12–R19).
//
// The button is a toggle: "highlighted" means aria-pressed="true", as for a
// chosen poll answer. Its accessible name starts with "Like", and it shows
// the count.

const aQuack = (
  overrides: { id?: string; text?: string; likeCount?: number; likedByMe?: boolean } = {},
): Quack => {
  const { id = "q1", text = "Bread at noon?", likeCount = 0 } = overrides
  const likes = { likeCount, likedByMe: overrides.likedByMe ?? false }
  return {
    id,
    text,
    mood: null,
    userId: "jane",
    createdAt: new Date("2026-11-29T12:00:00Z"),
    user: { id: "jane", name: "Jane Doe", username: "jane" },
    ...CONVERSATION_START,
    poll: null,
    ...likes,
  }
}

// A deleted quack kept because it has replies (docs/adr/0002).
const aPlaceholder = (): Quack => ({
  ...aQuack({ id: "q2", likeCount: 0 }),
  text: null,
  userId: null,
  user: null,
  isDeleted: true,
  replyCount: 1,
})

const listKey = quackKeys.list(undefined)

// The feed as the page renders it: from the cached list. Loading the list
// again (a refetch) is counted, and returns what the cache holds by then.
const renderFeed = (quacks: Quack[]) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData<QuacksData>(listKey, { quacks })
  const loadList = vi.fn(() => queryClient.getQueryData<QuacksData>(listKey) ?? { quacks: [] })

  function Feed() {
    const { data } = useQuery({ queryKey: listKey, queryFn: loadList, staleTime: Infinity })
    return (
      <QuackList
        quacks={data?.quacks ?? []}
        currentUserId="me"
      />
    )
  }

  render(
    <QueryClientProvider client={queryClient}>
      <Feed />
    </QueryClientProvider>,
  )
  return { loadList }
}

// The network, faked behind the real API client. `answer` decides what the
// server says to each like request; a pending promise keeps it waiting.
type Answer = { status: number; body: unknown } | Promise<never>
const stubServer = (answer: (request: Request) => Answer) => {
  const fetchMock = vi.fn((request: Request) => {
    const result = answer(request)
    if (result instanceof Promise) return result
    return Promise.resolve(
      new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { "Content-Type": "application/json" },
      }),
    )
  })
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

const neverAnswers = () => new Promise<never>(() => undefined)

const likeButtonOf = (text: string) => {
  const article = screen.getByText(text).closest("article")
  if (!article) throw new Error(`no quack "${text}"`)
  return within(article).getByRole("button", { name: /^like/i })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("The like button", () => {
  it("R12: a quack nobody liked shows the button, not highlighted, with 0", () => {
    renderFeed([aQuack({ likeCount: 0, likedByMe: false })])

    const button = likeButtonOf("Bread at noon?")
    expect(button).toHaveAttribute("aria-pressed", "false")
    expect(button).toHaveTextContent("0")
  })

  it("R13: a quack I like is highlighted and shows the count", () => {
    renderFeed([aQuack({ likeCount: 5, likedByMe: true })])

    const button = likeButtonOf("Bread at noon?")
    expect(button).toHaveAttribute("aria-pressed", "true")
    expect(button).toHaveTextContent("5")
  })

  it("R14: liking shows at once, before the server answers", async () => {
    const fetchMock = stubServer(neverAnswers)
    renderFeed([aQuack({ likeCount: 0, likedByMe: false })])

    await userEvent.click(likeButtonOf("Bread at noon?"))

    expect(likeButtonOf("Bread at noon?")).toHaveAttribute("aria-pressed", "true")
    expect(likeButtonOf("Bread at noon?")).toHaveTextContent("1")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0].method).toBe("PUT")
  })

  it("R15: taking a like back shows at once, before the server answers", async () => {
    const fetchMock = stubServer(neverAnswers)
    renderFeed([aQuack({ likeCount: 3, likedByMe: true })])

    await userEvent.click(likeButtonOf("Bread at noon?"))

    expect(likeButtonOf("Bread at noon?")).toHaveAttribute("aria-pressed", "false")
    expect(likeButtonOf("Bread at noon?")).toHaveTextContent("2")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0].method).toBe("DELETE")
  })

  it("R16: a like that fails to save is undone, and a message says so", async () => {
    stubServer(() => ({ status: 500, body: { statusCode: 500, message: "Internal server error" } }))
    renderFeed([aQuack({ likeCount: 0, likedByMe: false })])

    await userEvent.click(likeButtonOf("Bread at noon?"))

    expect(await screen.findByRole("alert")).toHaveTextContent(/wasn't saved/i)
    expect(likeButtonOf("Bread at noon?")).toHaveAttribute("aria-pressed", "false")
    expect(likeButtonOf("Bread at noon?")).toHaveTextContent("0")
  })

  it("R17: taking back a like that fails to save is undone, and a message says so", async () => {
    stubServer(() => ({ status: 500, body: { statusCode: 500, message: "Internal server error" } }))
    renderFeed([aQuack({ likeCount: 3, likedByMe: true })])

    await userEvent.click(likeButtonOf("Bread at noon?"))

    expect(await screen.findByRole("alert")).toHaveTextContent(/wasn't saved/i)
    expect(likeButtonOf("Bread at noon?")).toHaveAttribute("aria-pressed", "true")
    expect(likeButtonOf("Bread at noon?")).toHaveTextContent("3")
  })

  it.each([
    [404, "Quack q1 not found"],
    [409, "A deleted quack can't be liked"],
  ])(
    "R18: when the quack was deleted meanwhile (%i), the like is undone, I'm told, and the list loads again",
    async (status, message) => {
      stubServer(() => ({ status, body: { statusCode: status, message } }))
      const { loadList } = renderFeed([aQuack({ likeCount: 0, likedByMe: false })])
      const loadsBefore = loadList.mock.calls.length

      await userEvent.click(likeButtonOf("Bread at noon?"))

      expect(await screen.findByRole("alert")).toHaveTextContent("This quack was deleted")
      expect(likeButtonOf("Bread at noon?")).toHaveAttribute("aria-pressed", "false")
      expect(likeButtonOf("Bread at noon?")).toHaveTextContent("0")
      await waitFor(() => expect(loadList.mock.calls.length).toBeGreaterThan(loadsBefore))
    },
  )

  it("R19: the deleted-quack marker has no like button and no count", () => {
    renderFeed([aQuack({ text: "Still here", likeCount: 1 }), aPlaceholder()])

    // The live quack next to it does have one, so the check below is not
    // passing just because there are no like buttons anywhere.
    expect(likeButtonOf("Still here")).toBeInTheDocument()
    const marker = screen.getByText("This quack was deleted.").closest("article")
    expect(marker).not.toBeNull()
    expect(within(marker!).queryByRole("button", { name: /^like/i })).toBeNull()
    expect(within(marker!).queryByText("0")).toBeNull()
  })
})
