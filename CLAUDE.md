# Quacker — starter template

Full-stack teaching template: pnpm monorepo with two apps.

- `apps/backend` — NestJS + Prisma + Postgres. Auth: BetterAuth (mounted at `/api/auth/*`, treat as a black box). API docs: Swagger at `/api/docs`.
- `apps/frontend` — React + Vite + TanStack Router/Query, Tailwind + shadcn/ui, `ky` + `zod` API client. Feature folders under `src/features/`.

The worked example is the quack feed: `Quack` model → seed → repository → service → `GET`/`POST /api/quacks` (DTO-validated, author taken from the session) → zod schema → TanStack Query → list page + post form. Copy its pattern for new features.

**Before writing or changing any UI, read [`DESIGN.md`](DESIGN.md).** It is a contract, not a suggestion — it exists to stop generated screens drifting into generic nested cards.

**Before changing the data model or the structure of the app, check the index of decisions in [`docs/adr/README.md`](docs/adr/README.md).**

## Commands

- `pnpm dev` — everything: env files, Postgres (Docker), migrate, seed, both dev servers
- `pnpm check-all` — lint + type-check + tests + build (same as CI)
- `pnpm backend test` / `pnpm frontend test:ci` — unit tests
- `pnpm backend test:int` — integration tests (`*.int-spec.ts`): the Nest app over HTTP (supertest) against the `quacker_test` database, wiped before each test ([ADR 0003](docs/adr/0003-integration-tests-run-on-node-test.md))
- `pnpm frontend e2e` — Playwright tests in `apps/frontend/e2e`
- `pnpm backend prisma:migrations:run` — create/apply migrations after schema changes

## Conventions

Deliberately sparse — this file grows as the team learns what it expects from generated code. Add rules here when you find yourself repeating the same review feedback.

### CI: four jobs on a pull request

`verify` (format, lint, types, unit tests, build), `test-integration`, `test-e2e` and `test-changes`. The last one is informational: it goes red when a PR removes or rewrites lines in an existing test file (`scripts/check-changed-tests.js`) so a reviewer checks no test got weaker. It is deliberately not a required check — don't make it one, and don't "fix" it by editing the script.

### UI controls come from the kit

Need a control that isn't in `src/components/ui/`? Add it with `pnpm dlx shadcn@latest add <name>` — don't hand-roll one in a feature folder, even where a native input would do the job. One accessibility implementation to reason about beats a per-control judgement call.

The CLI puts `shadow-xs`/`shadow-sm` on inputs, textareas and cards. [`DESIGN.md`](DESIGN.md) keeps shadows for things that genuinely float — dialogs, dropdowns, toasts. Strip them.

The CLI also writes `import { cn } from "cn"` and installs an unrelated npm package called `cn`. After every `add`: point the import at `@/lib/utils`, and revert `apps/frontend/package.json` and `pnpm-lock.yaml` if they gained `cn`. Answer "no" when it offers to overwrite an existing component.

### Read API error bodies from `error.data`

ky 2 reads the body of a failed response into `HTTPError.data` before `beforeError` hooks run, so `error.response.json()` / `.clone().json()` throws. Use `error.data` (see `api-client.ts` and `features/quack/api/polls.ts`). Test error handling through the real client with a stubbed `fetch`, not by mocking the API module — a module mock hides this.

### User stories are written for the client

Stories in `docs/stories/` are read by the product owner, not by developers. They say who wants it, what they get and why; acceptance criteria a person can check in the browser with a yes or no; what is out of scope; and what the page shows when there is nothing to show. No endpoints, query params, libraries, component names or code — those belong in the PR description.

### Prisma `contains` does not escape `%` and `_`

It becomes `ILIKE '%term%'` with the term inserted as-is, so a user searching for `%` matches every row. Escape `\`, `%` and `_` before passing user input to `contains`/`startsWith`/`endsWith` (see `escapeLikePattern` in the quack repository).

### A component that disappears on success uses `mutateAsync`

Callbacks passed per call, as in `mutate(vars, { onSuccess })`, never run once the component has unmounted, and a delete button unmounts the moment its quack leaves the list. Use `mutateAsync(vars).then(…)` there (see `DeleteQuackButton`), or put the logic in the hook's own `onSuccess`, which always runs.

### Permissions are decided on the server, and the write is scoped too

Who may change something (the owner, or a role such as `admin`) is checked in the service, never only in React; hiding a button is convenience. Also put the owner into the write itself, as in `deleteMany({ where: { id, userId } })` in the quack repository, so a check that is wrong or switched off still can't touch someone else's data. "Me" always comes from the session (`@User()`), never from a `userId` in the URL or body. An E2E test for a permission asserts the server's status code (403, 204), not only that something vanished from the screen: a feed that failed to load "passes" that too.

### A deleted quack can still be a row

Deleting a quack that has replies does not remove the row: it becomes a placeholder with `deletedAt` set and no text, author, mood, hashtags or poll ([ADR 0002](docs/adr/0002-deleted-quack-with-replies-becomes-placeholder.md)). So `text`, `userId` and `user` can be null wherever a quack is read, a new list or count must filter `deletedAt: null` (see `buildListScope`), and a new content column on `Quack` must be cleared in `deleteQuack` and added to the `quack_placeholder_empty_check` constraint. Delete through `QuackRepository.deleteQuack`, never with a plain `delete` on a quack.

### The app is already running

Assume the dev servers are up, but check that what answers is this application before you rely on it: other projects built from the same template use the same ports (3050/4050) and can even share the database. Quacker's page title is `Quacker` and `GET /api/quacks` answers 401 when signed out. Don't start a second instance, don't restart it, don't run `pnpm dev`.

Don't reach for the browser to check your own work. Tests and type-checks are the evidence; open the running app when asked to, not on your own initiative.
