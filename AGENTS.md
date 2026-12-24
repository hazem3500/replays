# Replays: agent guide

Record browser sessions into portable replay bundles; capture with Node/CDP or the browser recorder, then serve and play them in a self-hosted React viewer.

Read the nearest area guide and [ownership map](docs/ownership.md) first; don't refactor an actively owned surface without coordinating with its owner.

## Commit credit

Commits and PRs are credited to Hazem only: never add Co-Authored-By trailers for AI tools, 'Generated with' lines, or bot credits in commit messages or PR descriptions.

## Architecture map

| Area | Responsibility | Import direction for new code |
| --- | --- | --- |
| `src/shared/` | Portable replay, edits, context and privacy contracts | No Node, React or environment-specific modules |
| `src/capture/` | Node/CDP capture, sanitizing, upload and CLI helpers | Shared contracts; injected recorder stays browser-safe |
| `src/server/` | HTTP, auth, storage, media rendering and host runtime | Shared, plugin/config APIs; never client or recorder |
| `src/plugin/`, `src/config/` | Public host-plugin API and configuration | Shared contracts and public plugin types |
| `src/first-party/` | IAP and GCS plugins | Public plugin API and shared contracts |
| `src/recorder/` | Browser-only recording, sanitizing, upload and default UI | Recorder modules and rrweb; no Node/server/client imports |
| `src/client/` | React viewer, editor, index and settings | Client/shared; no Node/server/capture imports |
| `src/client/components/ui/` | Base UI presentational primitives | UI primitives and `client/lib/utils.ts`; no app stores |
| `src/client/plugins/` | Browser extension API, registry and slot mounting | Public contracts; avoid feature implementation imports |
| `stories/`, `test/`, `e2e/` | Component states, logic/contracts, browser flows | Stories stay browser-only; tests may cross areas |
| `scripts/`, `tools/`, `budgets/` | Builds, quality reports, policy and ratchets | Development tooling only |

These directions govern new code; existing debt is measured separately. `.oxlintrc.json` enforces shared/client boundaries. Public setup: [CONTRIBUTING.md](CONTRIBUTING.md), [docs/tooling.md](docs/tooling.md).

## Commands

Everything runs on the session's own Boat, never oz-box. Use the actual T3 thread id; never borrow another thread's session.

```sh
oz-boat exec --session t3:<YOUR_THREAD_ID> -- pnpm install --frozen-lockfile
oz-boat exec --session t3:<YOUR_THREAD_ID> -- pnpm check:quick
oz-boat exec --session t3:<YOUR_THREAD_ID> -- pnpm check
oz-boat stop --session t3:<YOUR_THREAD_ID>
```

- `pnpm check:quick`: cached lint/format/tsrs types plus units affected by fetched `origin/main`. `pnpm test:changed` runs just that unit subset; `pnpm test:watch`, `pnpm typecheck:watch` and `pnpm dev` (API + Vite HMR) keep feedback live. Optional staged-only read-only hook: `pnpm hooks:install`.
- `pnpm check` is the full pre-handoff check (lint, format, root typecheck, unit tests, app build). Also run what the change touches: `typecheck:storybook`, `test:recorder`, `build:recorder`, `build:storybook`, `test:e2e`, `test:distro`, `test:pack`, `test:host-app`. `pnpm storybook` starts the story server; there is no Storybook test command, read `package.json` for scripts.
- Types use pinned tsrs with reference defaults (`--fast false`); type-aware lint stays on Oxlint until tsrs supports the same rules (`docs/quality-tooling.md`). `pnpm build` and `pnpm build:cli` replay cached Vite Task results while inputs match; `pnpm exec vp run --no-cache cached:build` forces a fresh viewer build. Single test file: `pnpm exec vp test run --config vitest.config.ts <file>`.
- Stop watch/server processes, then stop Boat, at handoff.

## CI

Open PRs with `gh pr create --draft` while iterating. CI skips drafts, so run the checks on your Boat; `gh pr ready` starts CI, then batch later fixes into one push. A PR runs one Gate job: lint, format, types, unit tests (only those reaching changed files; main runs all), builds and quality audits as Turborepo tasks, only those affected against the base, replayed from the shared remote cache (`pnpm exec turbo run typecheck test` on Boat shares it). End-to-end, browser and Docker suites run only on main and nightly; nightly ignores previous pass markers; labels never enable smoke on PRs. A red main opens or updates the "CI is failing on main" issue: fix forward. Details: [CI timings](docs/ci-performance.md).

## Invariants

- Preserve privacy defaults, URL/header redaction and masking. Coverage: `test/sanitize.test.ts`, `test/redaction.test.ts`, `test/capture-playwright.test.ts`, recorder sanitizer tests.
- Wire contracts live in `src/shared/`; update their hand-written JSON Schemas in `docs/formats/` in the same change (generation is planned, not implemented).
- Server source runs with Node type stripping: keep `erasableSyntaxOnly` and explicit `.ts` import extensions.
- Import the product name/slug from `src/shared/brand.ts`; host branding overrides live in `src/server/branding.ts`.
- Public request order: request policy → pre-auth hooks → adapter auth routes → authentication/identity/scopes/CSRF → application authorization → post-auth hooks → plugin/core dispatch. Internal render routes have a separate loopback/token gate. See `test/plugin-app.test.ts`, `test/plugin-registry.test.ts`, `test/app.test.ts`.
- Storage keys go through `assertKey` in `src/server/storage/types.ts`; compare-and-swap writes keep their version conflict checks.
- Public API means `package.json` exports plus the documented contracts. When it changes, update `test/public-api.test.ts`, [API stability](docs/api-stability.md), extension docs and `CHANGELOG.md`.

## React and UI conventions

- Use the shared `AnimatedIcon` for UI icons. Every interactive icon animates on hover, keyboard focus or a relevant state change, via Motion and the same control state for pointer and keyboard. Add missing icons to the shared definitions instead of using a static icon in a control. Respect `prefers-reduced-motion`, keep geometry and spacing stable, no continuous loops; decorative and status icons stay still until a meaningful state change. Applies to new and modified controls including recorder UI (use a browser-safe equivalent at the recorder boundary).
- Effect hooks are imported/called only in `src/client/hooks/`, the recorder adapter boundary `src/recorder/react/hooks/`, and story-local `stories/**/hooks/`. Derive values during render, handle actions in event handlers, subscribe through `useSyncExternalStore`, use a named hook for imperative setup. Don't move recorder code into the client to satisfy this.
- React Compiler is on: no `useMemo`, `useCallback` or `memo` (an exception needs profiling evidence and a scoped `oxlint-disable-next-line ... -- why:`). Prefer `use(Context)`, ref props, small composable components; avoid `forwardRef`, `React.FC`, `defaultProps`, nested component definitions. Bailout report: `pnpm quality:compiler` on Boat ([compiler-health](docs/compiler-health.md)).
- Files at most 400 lines: extract pure logic, then hooks, then views. Keep app data/navigation out of presentational components. Transport lives in `client/queries.ts` and the DB collections; navigation is TanStack Router (`client/routes/`, `client/router.tsx`, `client/routing/`; [client routing](docs/architecture/client-routing.md)). Start work is separately owned; don't duplicate it.
- Comments: none that narrate. Inside functions, JSX, trailing positions and standalone prose use only `why:` or `invariant:` tags; TSDoc on declarations explains contracts and reasons, never restates the name. License headers and tool directives are fine; every lint disable needs `-- why:`.
- Copy: no em or en dashes in user-visible copy (write ranges and asides in words); `replays/no-dash-in-copy` enforces it in strings, templates and JSX text, comments exempt.

## Tests

Test public behavior and real failure modes; mock only process boundaries (network, clock, filesystem, browser APIs), never our own modules. Mock client network with the shared MSW handlers in `test/msw/` (`setupMockApi`), not stubbed `fetch`. No snapshot-only, trivial getter/constant or type-shape tests; don't export private helpers just for tests. One behavior per `it`, named as a sentence. Logic in Vitest, UI behavior in story `play` or e2e, workflows in e2e. Ask which mutant a test would kill; if none, remove it.

## Dependencies and files

- A dependency must delete more hand-written code than the bytes it adds, have maintained typed ESM releases (normally within six months), pass the bundle budget, and not duplicate Base UI/TanStack/Effect primitives. Effect stays server-side; XState stays in the approval workflow.
- Where things live: plugin contracts `src/plugin/types.ts`, `src/client/plugins/api.ts`; slots `src/client/plugins/registry.ts`; settings `src/client/settings/`; theme `src/client/styles.css`; stories `stories/`; schemas `docs/formats/`.
- Don't edit `dist/`, commit local transcripts/evidence, sweep-format unrelated code, weaken safety gates, or raise a baseline to hide new debt. Existing violations are report-only/baselined; added files must meet the final rules.

## Bundle budget changes

`budgets/bundle.json` owns bundle caps. Run builds and `pnpm quality:size` on your Boat and commit its automatic cap decreases. Growth needs a specific `allowances` entry with the stable file name, new metric caps, reason and current feature PR URL, reviewed against the measured main/head diff. Never raise `files` caps directly, reuse an old allowance, or refresh main from feature output. See [quality-tooling](docs/quality-tooling.md#reviewed-feature-growth). The gate stays blocking.
