# Browser suite

Playwright specs that run against a throw-away instance of the real app (real server, real browser, fake Plex server).
Unit tests live next to the code (`src/**/*.test.ts(x)`, run with `npm test`).

## Run

```
npm run test:e2e                              # builds UI + backend into a temp folder, starts everything, runs the suite in Docker
npm run test:e2e -- -SkipBuild e2e/auth.spec.ts   # reuse the last build, run one spec
npm run test:e2e -- -SkipBackendBuild         # rebuild only the UI
npm run typecheck:e2e                         # type-check the specs
```

`run.ps1` needs Node, the .NET SDK and Docker. It starts the app on `127.0.0.1:5282` (change with `-Port`) with an empty
config folder, the fake Plex server (`fixtures/fake-plex.mjs`) on a free port of `127.0.0.1`, runs
`mcr.microsoft.com/playwright:v<version>-noble` (the version of `@playwright/test`) and stops what it started.
Nothing listens on a public interface.

`npm run test:e2e:raw` runs `playwright test` directly; set `E2E_BASE_URL`, `E2E_SETUP_CODE`, `E2E_PLEX_URL` and
`E2E_FAKE_PLEX_CONTROL` for a freshly started instance first.

## Rules of the suite

- One worker, one shared instance. Each test creates the users it needs through the admin API; nothing depends on the
  order except `00-first-setup.spec.ts` (consumes the one-time code, sorts first) and `zz-enforced-2fa.spec.ts` (switches
  the instance-wide two-factor duty on and always off again, sorts last).
- The server limits sign-in steps (10 per minute and address, 5 per minute and user name) and API requests (300 per minute).
  `helpers/budget.ts` paces against those limits, so a run can wait up to a minute between bursts. That is why the test
  timeout is long; `expect()` keeps its short timeout.
- Messages are asserted visible while typing (`pressSequentially`), before any blur or click.
- "Nothing moves": `helpers/layout.ts` snapshots position and size of every layout element before and after a message.
- Contrast is computed from `getComputedStyle` on the rendered pages (`helpers/contrast.ts`), both themes.
- Not covered: Plex per-user tokens, PIN fields and watchlists (plex.tv has fixed hosts and cannot be faked).
