# ADR 0003: Integration tests run on `node:test`, not Jest

## Status

Accepted, 2026-11-29. From adding the `test-integration` CI job.

## Context

Integration tests (`*.int-spec.ts`) start the whole Nest app and send it real HTTP requests with supertest, against a real Postgres. Unit tests run on Jest, so Jest was the obvious first choice.

The whole app imports BetterAuth, which ships only ES modules (`.mjs`), and so do several of its dependencies (`@noble/hashes`, …). The running app is fine: Node 24 can `require()` an ES module. Jest is not: it runs tests in its own CommonJS module system, which can neither load ES modules nor run the dynamic `import()` BetterAuth does inside, unless the whole suite moves to Jest's experimental ESM mode. Unit tests never hit this because they never load BetterAuth.

## Decision

Integration tests run on Node's built-in test runner, with TypeScript compiled by `ts-node` (as the seed script already does):

- `pnpm backend test:int` = `node --test` over `src/**/*.int-spec.ts`, one file at a time.
- Tests import `describe`/`it`/`before…` from `node:test` and assert with `node:assert/strict`; supertest's `.expect(status)` for status codes.
- `src/test/integration/` holds the setup: the test environment and its database guard (`test-env.ts`), migrations once per run (`global-setup.cjs`), and `createTestApp` / `resetDatabase` / `signUp` (`test-app.ts`).
- Jest's unit config ignores `*.int-spec.ts`.

## Considered options

1. **`node:test` + `ts-node` (chosen).** Runs the app the way production does, no extra dependencies, ~6 s locally. The cost is a second test API in the backend: no Jest globals, no `jest.fn()` in these files.
2. **Jest, converting ES modules with Babel (rejected).** Tried: converting every ES module under `node_modules` took over a minute per run, and still failed on BetterAuth's dynamic `import()`.
3. **Jest in experimental ESM mode (rejected).** Means moving the unit tests and their ts-jest setup to ESM as well, behind a Node flag that is still experimental.

## Consequences

- New integration tests copy `quacks.controller.int-spec.ts`: `node:test` imports, `resetDatabase` in `beforeEach`, sign in through `signUp`.
- They need a database named `*_test`; the guard in `test-env.ts` refuses anything else, so the dev database can't be wiped by a copied URL.
- If Jest ever supports `require()` of ES modules, option 2 becomes cheap and this can be superseded.
