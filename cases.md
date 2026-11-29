# Quack likes — test cases

From the product owner: "People want to show they like a quack without having to reply. I want a like button and a like count on every quack. Everyone can like a quack only once, and take the like back."

Decided while refining (2026-11-29):

- Any quack can be liked, **my own included**, and **replies too**.
- A quack nobody liked shows the button with **0**.
- Clicking changes the button and count **at once**; if saving fails they go back and a message says the like wasn't saved.
- If the quack was **deleted in the meantime**, I see "This quack was deleted" and the list refreshes.
- A **deleted quack's likes go with its content**: the empty "This quack was deleted" marker has no button and no count, and can't be liked.
- I am **never counted twice** (double click, two tabs), and the count and my highlighted button are **the same everywhere** the quack appears.
- **No live updating**: other people's likes show up when I reload or come back to the page, not by themselves.

Out of scope: counts updating live, who liked a quack, sorting by likes, notifications about likes.

Cases are written as **Given / When / Then**. "Alice" and "Bob" are two signed-in users; "a quack" is a normal quack (not a deleted marker) unless a case says otherwise.

---

## 1. Rules (unit tests)

### Backend: liking and taking a like back

**R1 — A like is counted**
Given a quack by Bob with 0 likes
When Alice likes it
Then it has 1 like and it is liked by Alice

**R2 — Liking twice counts once**
Given Alice already likes the quack
When Alice likes it again
Then it still has 1 like

**R3 — Taking a like back**
Given Alice likes the quack and it has 1 like
When Alice takes her like back
Then it has 0 likes and it is not liked by Alice

**R4 — Taking back a like that isn't there changes nothing**
Given Alice doesn't like the quack and it has 2 likes from others
When Alice takes her like back
Then it still has 2 likes and nothing fails

**R5 — Everyone's likes add up, each person's own state is separate**
Given Alice and Bob both like the quack
When Alice and Carol each read it
Then both see 2 likes; Alice sees it as liked by her, Carol sees it as not liked by her

**R6 — I can like my own quack**
Given a quack by Alice
When Alice likes it
Then it has 1 like and it is liked by Alice

**R7 — A reply can be liked**
Given a reply by Bob in a conversation
When Alice likes the reply
Then the reply has 1 like and the quack it answers is unchanged

**R8 — A deleted marker can't be liked**
Given a quack that was deleted and is kept as an empty marker because it has replies
When Alice likes it, or takes a like back
Then it is refused as "this quack was deleted" and nothing is stored

**R9 — A quack that doesn't exist can't be liked**
Given no quack with the given id
When Alice likes it, or takes a like back
Then it is refused as "not found"

**R10 — Deleting a quack that has replies removes its likes**
Given a quack with 3 likes and a reply
When its author deletes it
Then the empty marker that stays has no likes, and the reply keeps its own likes

**R11 — Deleting a quack without replies takes its likes with it**
Given a quack with 3 likes and no replies
When its author deletes it
Then the quack and its likes are gone and the delete succeeds

### Frontend: the like button

**R12 — Nobody liked it yet**
Given a quack with 0 likes that I haven't liked
When it is shown
Then I see the like button, not highlighted, with "0"

**R13 — My like is highlighted**
Given a quack with 5 likes, one of them mine
When it is shown
Then the button is highlighted and shows "5"

**R14 — Liking shows at once**
Given a quack with 0 likes that I haven't liked
When I click like
Then right away, before the server answers, the button is highlighted and shows "1"

**R15 — Taking back shows at once**
Given a quack with 3 likes, one of them mine
When I click like
Then right away the button is not highlighted and shows "2"

**R16 — A failed like is undone**
Given a quack with 0 likes that I haven't liked
When I click like and saving fails (server or network error)
Then the button goes back to not highlighted with "0", and a message says my like wasn't saved

**R17 — A failed take-back is undone**
Given a quack with 3 likes, one of them mine
When I click like and saving fails
Then the button goes back to highlighted with "3", and a message says the change wasn't saved

**R18 — The quack was deleted meanwhile**
Given a quack on my screen that its author has just deleted
When I click like and the server answers that the quack is gone or deleted
Then the like is undone, a message says "This quack was deleted", and the list is loaded again

**R19 — The deleted marker has no like button**
Given an empty "This quack was deleted" marker in a conversation
When it is shown
Then it has no like button and no count

---

## 2. API behaviour (integration tests)

Each test talks to the running app over HTTP against the test database. Status codes are asserted, not only what the response contains.

**A1 — Signed out can't like or take back**
Given a quack and no session
When liking it or taking a like back is requested
Then the answer is 401 and nothing is stored

**A2 — Like**
Given Alice is signed in and a quack by Bob with 0 likes
When Alice likes it
Then the answer is a success with 1 like, liked by Alice, and the feed then shows the quack with 1 like, liked by Alice

**A3 — Like twice**
Given Alice already likes the quack
When Alice likes it again
Then the answer is a success with still 1 like

**A4 — Two likes at the same moment count once**
Given Alice hasn't liked the quack
When two like requests from Alice arrive at the same time
Then both succeed and the quack has 1 like

**A5 — Take back**
Given Alice likes the quack
When Alice takes the like back
Then the answer is a success with 0 likes, not liked by Alice, and the feed then shows the same

**A6 — Take back twice**
Given Alice doesn't like the quack
When Alice takes a like back
Then the answer is a success and the count is unchanged

**A7 — Each user sees their own state**
Given Alice and Bob like a quack
When Carol reads the feed
Then she sees 2 likes and not liked by her; Alice and Bob each see 2 likes, liked by them

**A8 — Own quack**
Given a quack by Alice
When Alice likes it
Then the answer is a success with 1 like

**A9 — Reply**
Given a reply by Bob
When Alice likes it
Then the answer is a success, and the conversation shows the reply with 1 like, liked by Alice, and the quack it answers with its own count

**A10 — Deleted marker**
Given a deleted quack kept as a marker because it has replies
When Alice likes it, or takes a like back
Then the answer is 409, and the conversation shows the marker with no likes

**A11 — Missing quack**
Given no quack with the given id
When Alice likes it, or takes a like back
Then the answer is 404

**A12 — Deleting a liked quack with replies**
Given a quack with 2 likes and a reply with 1 like
When its author deletes the quack
Then the answer is 204, the marker has no likes, and the reply still has 1 like

**A13 — Deleting a liked quack without replies**
Given a quack with 2 likes and no replies
When its author deletes it
Then the answer is 204 and it is gone (the likes don't block the delete)

**A14 — Same count everywhere**
Given Alice likes a quack that has the hashtag #vse
When Alice reads All, Mine (as the author), a search that finds it, #vse and its conversation
Then every one shows the same count and liked by Alice

---

## 3. End-to-end flows (Playwright)

**E1 — Like and take it back (the product owner's examples)**
Given I am signed in and the feed shows a new quack of mine with "0" likes
When I click like
Then the count shows "1", my button is highlighted, and the server answered with success
When I reload the page
Then it still shows "1" and highlighted
When I click like again
Then the count shows "0" and my button is no longer highlighted, also after a reload

**E2 — Two people**
Given Alice and Bob are signed in, each in their own browser, and both see the same quack with "0"
When Alice likes it
Then Alice sees "1", highlighted
When Bob reloads
Then Bob sees "1", not highlighted
When Bob likes it
Then Bob sees "2", highlighted, and after reloading Alice sees "2", still highlighted

**E3 — Liking a quack that was just deleted**
Given Bob sees Alice's quack in his feed
When Alice deletes it, and then Bob, without reloading, clicks like on it
Then Bob sees the message "This quack was deleted", the quack disappears from his feed, and its count never went up for good

**E4 — Same count on the conversation page**
Given Alice likes a quack in the feed
When she opens its conversation
Then the quack at the top shows the same count and is highlighted, and she can like a reply there too
