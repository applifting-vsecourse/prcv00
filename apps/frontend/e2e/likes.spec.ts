import { expect, test, type Browser, type Locator, type Page } from "@playwright/test"

import { signIn } from "./signIn"

// Liking quacks end to end (cases.md, E1–E4). The like button is a toggle
// (aria-pressed) whose name starts with "Like" and which shows the count.

const API = "http://localhost:4050/api"

const likeButton = (quack: Locator) => quack.getByRole("button", { name: /^like/i })

// The count is the only number on the button.
const showsCount = async (quack: Locator, count: number) =>
  expect(likeButton(quack)).toHaveText(new RegExp(`^\\D*${count}\\D*$`))

const isHighlighted = async (quack: Locator, isPressed: boolean) =>
  expect(likeButton(quack)).toHaveAttribute("aria-pressed", String(isPressed))

// Clicks like and waits for the server's own answer, so a test can't pass on
// what the button shows before the server has stored anything.
const clickLike = async (page: Page, quack: Locator, method: "PUT" | "DELETE") => {
  await expect(likeButton(quack)).toBeVisible()
  const answered = page.waitForResponse(
    (response) => response.request().method() === method && response.url().endsWith("/like"),
  )
  await likeButton(quack).click()
  expect((await answered).status()).toBe(200)
}

// Everything a test posts, so it is cleaned up even when the test fails
// halfway (the feed must not fill up with leftovers while likes are red).
let posted: { page: Page; id: string }[] = []

const postQuack = async (page: Page, text: string, parentId?: string) => {
  const response = await page.request.post(`${API}/quacks`, { data: { text, parentId } })
  expect(response.status()).toBe(201)
  const { id } = (await response.json()) as { id: string }
  posted.push({ page, id })
  return id
}

// A second person needs a page of their own: one page holds one session.
let opened: Page[] = []
const signedInPage = async (browser: Browser, email: string, password: string) => {
  const page = await browser.newPage()
  opened.push(page)
  await signIn(page, email, password)
  return page
}

test.afterEach(async () => {
  // Newest first, so replies go before the quacks they answer. A quack the
  // test already deleted answers 404, which is fine.
  for (const { page, id } of posted.reverse()) {
    await page.request.delete(`${API}/quacks/${id}`)
  }
  posted = []
  for (const page of opened) await page.close()
  opened = []
})

test("E1: like a quack and take the like back", async ({ page }) => {
  const text = `Like me ${Date.now()}`
  await signIn(page, "caffeinatedduck@example.com", "password1")
  await postQuack(page, text)
  await page.goto("/quacks")
  const quack = page.getByRole("article").filter({ hasText: text })

  await showsCount(quack, 0)
  await isHighlighted(quack, false)

  await clickLike(page, quack, "PUT")
  await showsCount(quack, 1)
  await isHighlighted(quack, true)

  await page.reload()
  await showsCount(quack, 1)
  await isHighlighted(quack, true)

  await clickLike(page, quack, "DELETE")
  await showsCount(quack, 0)
  await isHighlighted(quack, false)

  await page.reload()
  await showsCount(quack, 0)
  await isHighlighted(quack, false)
})

test("E2: two people like the same quack", async ({ browser }) => {
  const text = `Shared bread ${Date.now()}`
  const alice = await signedInPage(browser, "caffeinatedduck@example.com", "password1")
  const bob = await signedInPage(browser, "deepduckthoughts@example.com", "password2")
  await postQuack(alice, text)
  await alice.goto("/quacks")
  await bob.goto("/quacks")
  const asAlice = alice.getByRole("article").filter({ hasText: text })
  const asBob = bob.getByRole("article").filter({ hasText: text })
  await showsCount(asAlice, 0)
  await showsCount(asBob, 0)

  await clickLike(alice, asAlice, "PUT")
  await showsCount(asAlice, 1)
  await isHighlighted(asAlice, true)

  await bob.reload()
  await showsCount(asBob, 1)
  await isHighlighted(asBob, false)

  await clickLike(bob, asBob, "PUT")
  await showsCount(asBob, 2)
  await isHighlighted(asBob, true)

  await alice.reload()
  await showsCount(asAlice, 2)
  await isHighlighted(asAlice, true)
})

test("E3: liking a quack that was just deleted", async ({ browser }) => {
  const text = `Gone soon ${Date.now()}`
  const alice = await signedInPage(browser, "caffeinatedduck@example.com", "password1")
  const bob = await signedInPage(browser, "deepduckthoughts@example.com", "password2")
  const id = await postQuack(alice, text)
  await bob.goto("/quacks")
  const asBob = bob.getByRole("article").filter({ hasText: text })
  await showsCount(asBob, 0)

  // Alice deletes it; Bob's page is now out of date.
  expect((await alice.request.delete(`${API}/quacks/${id}`)).status()).toBe(204)

  const refused = bob.waitForResponse(
    (response) => response.request().method() === "PUT" && response.url().endsWith("/like"),
  )
  await likeButton(asBob).click()
  expect((await refused).status()).toBe(404)

  await expect(bob.getByRole("alert")).toContainText("This quack was deleted")
  await expect(asBob).toHaveCount(0)
})

test("E4: the conversation page shows the same count, and replies can be liked", async ({
  browser,
}) => {
  const stamp = Date.now()
  const text = `Pond meeting ${stamp}`
  const replyText = `Count me in ${stamp}`
  const alice = await signedInPage(browser, "caffeinatedduck@example.com", "password1")
  const bob = await signedInPage(browser, "deepduckthoughts@example.com", "password2")
  const id = await postQuack(alice, text)
  await postQuack(bob, replyText, id)

  await alice.goto("/quacks")
  const inFeed = alice.getByRole("article").filter({ hasText: text })
  await clickLike(alice, inFeed, "PUT")
  await showsCount(inFeed, 1)

  await alice.goto(`/quacks/${id}`)
  const top = alice.getByRole("article").filter({ hasText: text })
  await showsCount(top, 1)
  await isHighlighted(top, true)

  const reply = alice.getByRole("article").filter({ hasText: replyText })
  await showsCount(reply, 0)
  await clickLike(alice, reply, "PUT")
  await showsCount(reply, 1)
  await isHighlighted(reply, true)
  // Liking the reply didn't touch the quack it answers.
  await showsCount(top, 1)
})
