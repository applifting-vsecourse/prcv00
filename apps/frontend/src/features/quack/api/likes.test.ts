import { afterEach, describe, expect, it, vi } from "vitest"

import { likeQuack, QuackGoneError, unlikeQuack } from "@/features/quack/api/likes"

// Goes through the real ky client; only the network is faked (CLAUDE.md:
// read API error bodies from error.data, test them through the real client).
const respondWith = (status: number, body: unknown) => {
  const fetchMock = vi.fn((_request: Request) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("likeQuack", () => {
  it("R14: sends my like for that quack and returns its likes as the server counts them", async () => {
    const fetchMock = respondWith(200, { likeCount: 1, likedByMe: true })

    await expect(likeQuack("q1")).resolves.toEqual({ likeCount: 1, likedByMe: true })
    const request = fetchMock.mock.calls[0]?.[0]
    expect(request?.method).toBe("PUT")
    expect(request?.url).toMatch(/\/quacks\/q1\/like$/)
  })

  it.each([
    [404, "Quack q1 not found"],
    [409, "A deleted quack can't be liked"],
  ])("R18: says the quack was deleted when the server answers %i", async (status, message) => {
    respondWith(status, { statusCode: status, message })

    await expect(likeQuack("q1")).rejects.toBeInstanceOf(QuackGoneError)
  })

  it("R16: passes other failures on as they are", async () => {
    respondWith(500, { statusCode: 500, message: "Internal server error" })

    const error: unknown = await likeQuack("q1").catch((e: unknown) => e)
    expect(error).not.toBeInstanceOf(QuackGoneError)
    expect(error).toHaveProperty("message", "Internal server error")
  })
})

describe("unlikeQuack", () => {
  it("R15: takes my like back and returns the quack's likes", async () => {
    const fetchMock = respondWith(200, { likeCount: 2, likedByMe: false })

    await expect(unlikeQuack("q1")).resolves.toEqual({ likeCount: 2, likedByMe: false })
    const request = fetchMock.mock.calls[0]?.[0]
    expect(request?.method).toBe("DELETE")
    expect(request?.url).toMatch(/\/quacks\/q1\/like$/)
  })

  it("R18: says the quack was deleted when the server answers 409", async () => {
    respondWith(409, { statusCode: 409, message: "A deleted quack can't be liked" })

    await expect(unlikeQuack("q1")).rejects.toBeInstanceOf(QuackGoneError)
  })
})
