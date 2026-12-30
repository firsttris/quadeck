---
description: >-
  Develop Quadeck: setup with demo data, architecture, tests, releases, screenshots and the documentation website.
---

# Development

Run Quadeck with demo data, without root or a server. You need [Bun](https://bun.sh/) 1.3 or newer;
`bun install` brings the rest.

```bash
git clone https://github.com/firsttris/quadeck
cd quadeck
bun install
QUADECK_DATA_DIR=.data QUADECK_FIXTURES=fixtures/demo QUADECK_UNLOCK=quadeck bun run dev   # http://localhost:3000
bun run check         # Biome: lint and format (bun run check:fix repairs what it can)
bun run typecheck
bun run test          # Vitest, under the Bun runtime because of bun:sqlite
bun run test:e2e      # Playwright against the production build with the demo fixtures
bun run build         # Vite build into dist/
bun run start         # run dist/ without compiling
bun run compile       # single binary for this platform into release/
```

On the first start the page asks for the setup token in `.data/setup-token`.

### Demo data

- `QUADECK_FIXTURES=fixtures/demo` makes every collector and helper backend read the host from JSON
  files: an Arch NAS with eight containers, failed units, timers, SMART data, shares, SSH keys and a
  network.
- Changes to the host (a new timer, a share) live in memory until the restart; what Quadeck stores
  itself (layout, links, notification channels, speed tests) goes to the database in `.data`.
- `QUADECK_UNLOCK=quadeck` unlocks with the Quadeck password, so no root is needed.

Without fixtures, `bun run dev` reads the real host and needs root for the helper parts (or run
`sudo quadeck helper` from a compiled binary next to it).

## Architecture

```
src/main.ts                   binary entry: CLI (serve, helper, job, update, …), Bun.serve, static assets
src/unit-file.ts              the two systemd units printed by `quadeck print-unit`
src/server/
  hub.ts                      runs the collectors on their intervals, builds the Snapshot, pushes it over SSE
  hub-source.ts, hub-demo.ts  where the hub's data comes from: the running system or the demo data
  collectors/                 system, gpu, disks, podman, systemd, shares: read-only host data
  registry.ts                 merge: Caddy route → container → unit → labels → overrides → service tiles
  providers/caddy.ts          service discovery from Caddy (admin API, caddy adapt, Caddyfile reader)
  metrics.ts                  metric history in SQLite (30 s samples, 7 days; SMART hourly, 1 year)
  health.ts                   HTTP probes
  notify.ts                   notification evaluation and delivery
  auth.ts, http.ts, guard.ts  login, sessions, CSRF, rate limit, read-only guard
  privileged/                 the Privileged interface: LocalPrivileged (root / fixtures), HelperClient (socket),
                              helper-server.ts (routes), gate.ts (unlock), crypt.ts (shadow check)
  packages/                   package managers, AUR, image updates, jobs (systemd-run or spawn), `quadeck job`
  quadlets/                   Quadlet files, generator dry run, git history, Podman settings, compose import
  systemd/editor.ts           unit files, overrides, systemd-analyze verify, history
  timers/backend.ts           timers list, own timers, schedule overrides
  backup/, terminal/          restic backups and clients; terminal sessions
  shares/, ssh/, smart/, files/, network/, fstab/, boot/, users/, hardware/, caddy/
                              one backend each, System* for the host and Fixture* for demo data
  speedtest.ts                speed test (Cloudflare), automatic runs, history
  db/                         Drizzle schema, generated migrations
src/shared/                   types and pure logic used by server and UI: ini editing, quadlet keys,
                              timers (schedule builder, cron), unit-files, notify, network, smart assessment
src/routes/_app/*.tsx         pages; src/routes/api/**  server routes (TanStack Start)
src/components/               UI: editors, dialogs, charts, grid, jobs, unlock
src/lib/                      client helpers: api, formatting, diff, palette
fixtures/demo/                the demo host
tests/                        Vitest;  e2e/  Playwright
scripts/                      compile.ts (binaries), start.ts, gen-migrations.ts
```

### The Privileged interface

Every root action is a method on `Privileged` (`src/server/privileged/actions.ts`) with two
implementations:

- `LocalPrivileged` does the work in-process (Quadeck runs as root, or with fixtures);
- `HelperClient` sends the same call over the Unix socket to `quadeck helper`, which runs
  `LocalPrivileged` behind `helper-server.ts`.

To add an action:

1. a method on the interface and its implementation in a backend (`System*` and `Fixture*`);
2. a route in `HELPER_ROUTES` with input validation, and the client method;
3. for anything that writes, `this.gate.check(token)` and an entry in `LOGGED`
   (`src/server/privileged/changes.ts`).

### Snapshot and live updates

`hub.ts` runs each collector on its own interval (slower while no browser is connected, `pace.ts`),
merges the results into one `Snapshot` and pushes changes to the browser over Server-Sent Events
(`/api/events`). Pages that need more (packages, SMART details, timers, network) fetch their own
`/api/*` route.

### Database

SQLite through `bun:sqlite` and Drizzle, in `QUADECK_DATA_DIR/quadeck.db` (WAL). It stores only
what you decided (password, sessions, layout, overrides, links, settings, notification state) and
the metric history; everything discovered is recomputed live.

Schema changes: edit `src/server/db/schema.ts`, then `bun run db:generate`; migrations run at startup.

## Tests

- **Parsers:** the output of systemd, Podman, Caddy, `smartctl`, `ss`, `ip`, firewalls, package
  managers, `/proc` and sysfs.
- **Pure logic:** service merge, layout, INI editing, Quadlet lint, compose import, schedules, SMART
  assessment, notification rules, firewall verdicts.
- **Backends:** fixture backends end to end; real `systemd-analyze`, `smartctl`, `testparm` and
  `exportfs` where installed; SSH keys; file jobs with real `cp`/`mv`/`rm`.
- **Helper and auth:** socket, unlock gate, system password check, setup, login, sessions, CSRF, rate
  limit.
- **E2E:** Playwright against the production build with fixtures: first start and login, the pages
  and their main actions, English scan.

`bun run test` runs the unit tests, `bun run test:e2e` the Playwright suite.

CI runs Biome, typecheck, both suites, the binary builds and a smoke test on the supported
distributions. The E2E files share one server, so CI splits them by file across four runners
(`--shard`); `e2e/global-setup.ts` sets the password on the shards without `dashboard.spec.ts`, which
tests the first start.

## Releases

A release is a tag `vX.Y.Z`, as in the other projects
([firsttris/workflows](https://github.com/firsttris/workflows)). Create it either way:

- without a checkout: Actions → *Bump version* → patch, minor or major (`bump.yml`) raises the
  version in `package.json`, commits it as `Release vX.Y.Z` on `main`, tags it and starts the
  release workflow on the tag;
- on a checkout: `bun run release:patch` (or `:minor`, `:major`) does the same and pushes commit and
  tag.

The release workflow then:

1. runs the whole CI;
2. builds `quadeck-linux-x64-baseline`, `-arm64`, `-x64-musl` and `-arm64-musl` with
   `bun build --compile --trim` (without Bun's own command line, a good 40 % smaller) and writes
   `SHA256SUMS`;
3. checks that the tag matches `package.json` and publishes everything with `install.sh` as a GitHub
   release with generated notes (`quadeck update` and `install.sh` take the newest one);
4. pushes the demo image to Docker Hub and GitHub's registry.

## Screenshots

`bun run screenshots` (`scripts/screenshots.sh`) builds, starts the demo with a fresh data directory,
takes the pictures in English (`scripts/screenshots.mjs`: `docs/screenshot-*.png` and the social
preview) and stops the demo. `CHROMIUM_PATH=/usr/bin/chromium bun run screenshots` uses a local
Chromium.

After a change to the look, run **Update screenshots** (Actions → Run workflow,
`.github/workflows/screenshots.yml`) on the branch: it takes the pictures in the official
Playwright image and commits the ones that changed.

## Documentation website

`docs/` is also the website <https://firsttris.github.io/quadeck/>: `website/` builds it with Astro
Starlight and [@speicherstadt/docs](https://github.com/Speicherstadt/bausteine/tree/main/packages/docs).
`.github/workflows/docs.yml` checks it in pull requests and publishes it from `main`.

```sh
cd website
bun install
bun run dev        # preview that reloads on save
bun run build && bun run typecheck && bun run check:dist   # what CI runs
```

- A new page gets a `description:` in its front matter and an entry in `website/src/nav.ts`.
- The pages must still read well on GitHub: relative links, images with relative paths.
- The start page (`index.md`) and the overview (`overview.md`) also exist in German in `docs/de/`.

## Conventions

- Strict TypeScript, no `any`; shared logic goes to `src/shared` so the UI and the server use the
  same validation.
- Processes are started with `run([...argv])` from `src/server/exec.ts`, never through a shell.
- Everything a backend writes is validated with the tool that will read it (`testparm`,
  `exportfs`, `sshd -t`, `systemd-analyze verify`, the Quadlet generator), keeps a backup or a
  history, and is rolled back when the tool refuses.
- Every feature has a `Fixture*` backend so it can be seen and tested without the real host.
- Colors come from the theme variables in `src/styles.css`, never as fixed values: `bg-panel`,
  `border-rim`, `text-accent`, `bg-accent/10` in classes, `var(--color-accent)` in inline styles
  and SVG attributes. The themes (`src/lib/theme.ts`) redefine surfaces, borders, accent, the
  second chart color (`accent-2`) and glow; ok, warning and error (`ok`, `warn`, `bad`) stay the
  same in every theme. `tests/theme.test.ts` fails on a default palette color in a component and
  checks the contrast of every theme; a new theme needs a block in `styles.css` and a swatch.
- Lint and format with [Biome](https://biomejs.dev) (`biome.jsonc`); CI runs `biome ci`. A rule
  switched off there says why; a single exception is a `// biome-ignore <rule>: <reason>` comment at
  the spot.

### Translations

UI texts exist in German and English ([Paraglide JS](https://inlang.com/m/gerre34r/library-inlang-paraglideJs));
code comments and documentation are English.

- Texts live in `messages/de.json` and `messages/en.json` (inlang message format). `bun run i18n`
  compiles them into `src/paraglide` (git-ignored; the Vite plugin, `typecheck` and `test` do it too).
- Keys are `area_group_name` in lowerCamelCase segments (`fstab_error_deviceMissing`,
  `proxy_confirm_save`), placeholders say what goes in (`{path}`, `{reason}`, `{count}`).
- Plurals use `plural` variants, yes/no variants a selector on an input passed as `'true'`/`'false'`;
  numbers can be formatted per language (`local x = value: number …`).
- Components call `m.units_title()` or `m.proxy_errors_exists({ a, line })`
  (`import { m } from '~/paraglide/messages'`); for a key chosen at runtime
  `pickMsg({ ok: m.x_ok, failed: m.x_failed }, status)`, around React elements
  `rich(m.key, { file: <code>…</code> })`.
- Code outside components (`src/shared`, `src/server`, `src/lib`) uses
  `msg(m.proxy_errors_exists, { a, line })` from `src/shared/i18n.ts`, never at module top level.
- Name messages statically (`m.key`, never by a key string), so the browser bundle carries only what
  its pages use (`src/server/lang.ts` has the server's key table).
- `msg()` answers in the viewer's language (cookie `qd_lang`, else `Accept-Language`). In the root
  helper and background work it returns key and inputs (which can be messages), rendered at the end
  in JSON responses, the event stream and notifications.
- `tests/i18n.test.ts`: both files have the same keys and placeholders, nothing is empty, every
  message is used and every key used exists.
- `e2e/zz-i18n.spec.ts` walks every page in English and fails on German leftovers.
- Only the UI is bilingual. Everything Quadeck writes for the system is English: comments and headers
  in files it writes (drop-ins, timers, boot entries, exports, sudoers), Git messages of the Quadlet
  history, systemd descriptions, log lines and the CLI. Where Quadeck recognises its own files again,
  it also accepts the German markers older versions wrote.
