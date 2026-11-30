# Architecture

## Stack

Next.js 16 (App Router, Turbopack in dev) · React 19 · TypeScript ·
Prisma 7 + PostgreSQL 16 · Tailwind CSS 4 · shadcn/ui (new-york) on Radix ·
Sentry · Nodemailer.

`@/` resolves to `src/`.

## Layers

```
src/app/(public)      public site, login pages, booth check-in, signage screens
src/app/(protected)   sidebar layout; /admin for VTK, /dashboard for companies
src/app/actions/      server actions — the main write path
src/app/api/          route handlers: files, OAuth, QR scans, cron, webhooks
src/lib/repos/        ALL database access lives here
src/lib/              auth, email, caches, page loaders (*-data.ts), SVG booth extraction, utils
src/components/ui/    shadcn primitives (generated — regenerate, don't hand-edit)
src/components/site/  the public site chrome — SiteHeader is the only header
prisma/schema.prisma  the source of truth for the data model
```

**The rule that matters:** pages, components and actions call
`src/lib/repos/*`. They do not import `prisma` directly. Repos return
Directus-era shapes (see `_shape.ts`) — that mapping is why the rule exists.

## The public site header

`src/components/site/SiteHeader.tsx` is **the** public header. There is no
other one — five hand-copied versions existed until they had visibly drifted
(the Admin button in one of them, dead Events buttons on the company page, a
campaign link that only changed one page), so anything a header needs is a prop
on this component:

| Prop | For |
|---|---|
| `navItems` | Replaces the standard nav. The event page passes its Floorplan / Matching / CV Upload buttons; implies no Events dropdown. |
| `extraNavItems` | Appends to the standard nav (the company page's "Discovery Stage"). |
| `showEventsMenu` | Force the Events dropdown on or off. |
| `dark` | Dark treatment, for pages with a dark hero. |

The account cluster — Admin / Company Dashboard / Student login / Contact and
the student menu — is deliberately **not** customisable, because divergence
there is what caused the drift. The Admin button shows whenever a staff account
is signed in, on every public page or none.

Who is signed in is resolved on the server by the `(site)` layout and handed
to the header through `header-session.tsx`, so the first paint already shows
the right buttons (it used to show the signed-out ones until `/api/user/check`
answered after hydration). That makes every public page dynamic -- there is no
CDN in front of the site, and most of them already were. The header still
re-checks `/api/user/check` on navigation and window focus, because a
client-side navigation does not re-render the layout.

`FEATURED_EVENT_LINK` at the top of that file swaps the Events dropdown for a
single campaign link ("Jobfair 2027"). One edit changes every page.

The filled pill marks the link of the page being viewed. On phones the links
sit in a strip that scrolls sideways (with the current one scrolled into view),
so the menu button always stays on screen. The menus fade in with CSS
(`tw-animate-css`); framer-motion is kept off this component because it would
load on every public page.

## Routing notes

- `src/app/(protected)/layout.tsx` resolves the viewer from cookies and renders
  the sidebar; an unauthenticated visitor gets a sign-in prompt instead. There
  is **no `middleware.ts`** — authorization is done per page/route, not at the
  edge.
- `(protected)` is `force-dynamic` and marked `noindex`.
- Most other routes are dynamic too. Assume server rendering per request.

## Caching

Several hot read paths have hand-rolled in-process caches:
`event-page-cache.ts`, `company-page-cache.ts`, `floorplan-cache.ts`,
`our-students-cache.ts`, `homepage-cache.ts`. They are per-container and reset
on deploy — fine for one container, worth knowing before scaling out.

A cached read path needs two things, and `homepage-cache.ts` is the worked
example of both:

- **A write that invalidates it.** `/api/homepage` feeds the homepage team
  section from `users`, so every write in `app/actions/admin-users.ts` calls
  `invalidateHomepageCache()`. Without it an edit is invisible until the TTL
  lapses, which reads as a save that silently failed.
- **Cache headers that separate browser from CDN.** Put the shared-cache
  lifetime in `CDN-Cache-Control` and leave `Cache-Control` at
  `public, max-age=0, must-revalidate`. A single header carrying `s-maxage` and
  `stale-while-revalidate` but no `max-age` also lets the *browser* serve a
  stale body, for the whole SWR window, long after the server is correct.

The cache lives on `globalThis`, like the client in `lib/prisma.ts`: the route
that reads it and the actions that clear it can be bundled separately, and a
plain module variable would give each its own copy. The event-page, floorplan,
company-page and our-students caches get this from `createTtlCache()` in
`src/lib/ttl-cache.ts`; build a new cache on it rather than on a module `Map`.

## Service worker

`public/sw.js` handles only same-origin GETs it can answer from a cache: files
from `/api/files` (immutable, cache first), `/api/events` (network first) and
the precached `/` and logo (network first, cached copy offline). Everything
else -- scripts, server actions, cross-origin calls -- goes straight to the
network. Bump `CACHE_NAME` when a precached asset changes, or browsers keep
serving the old copy offline.

## Background work

`src/lib/email-job-manager.ts` runs batched email jobs in process (queued →
processing → completed, with cooldowns for SMTP rate limits). Admin UI at
`/admin/email-queue`. `src/app/api/cron/` holds endpoints meant to be hit on a
schedule. Each is a `GET` that answers 401 unless it carries
`Authorization: Bearer $CRON_SECRET` (and refuses everything while
`CRON_SECRET` is unset), and writes one `cron` row to `system_logs` per run:

| Endpoint | When | What |
|---|---|---|
| `/api/cron/sync-company-matches` | daily, 00:00 UTC | Syncs every active matching software's company matches. |
| `/api/cron/form-reminders` | **daily**, 08:00 UTC | Automatic form reminders (BR-65): mails companies that still have not filled in a company form with reminders switched on, at most once per `interval_weeks` each. See [data-model.md](data-model.md#automatic-form-reminders). |

`vercel.json` lists both schedules, but the app runs as a Docker container
with no scheduler of its own: something outside it (the host's cron, a CI
schedule, an uptime pinger) has to call these URLs. The reminder intervals
are counted in days, so `form-reminders` must be called **once a day** --
less often delays reminders, more often sends nothing extra. Its
`?dryRun=1` sends and writes nothing and returns, per form, how many companies
are due and the mail the first of them would get; use it to check a template
or a schedule before switching it on. On the dev site (`DEV_ENVIRONMENT`)
`sendEmail()` sends nothing, but the run still records the companies as
reminded. `/admin/system-status` shows each endpoint's last run.

## System logs

Technical events the IT admins need without shell access to the server go
into the `system_logs` table through `logSystemEvent()` in
`src/lib/repos/system-logs.ts`. It also prints to the console, so `docker logs`
still shows everything, and it **never throws** — logging sits on the login
path, and a failed write must not become a failed login.

Two admin pages read it, under the **Technical** group of the admin nav:

- `/admin/system-logs` — the log, filterable by source, level and event.
- `/admin/system-status` — VTK SSO configuration and reachability, login
  counts for the last 24 hours, email health (sent / failed / rate-limited in
  the last 24 hours, bulk jobs, the live queue), the environment, the last
  cron run and the newest applied migration. Secrets are shown only as "set".

Rows are kept for `SYSTEM_LOG_RETENTION_DAYS` (90). There is no cron job: the
first write after an hour has passed deletes the expired rows.

Sources so far:

- `vtk_sso` — every completed or failed student login flow.
- `student_accounts` — students changing their login email and deleting their
  account.
- `user_accounts` — company and staff accounts: sign-ins, password resets,
  invites and the invited rep's company setup. See [auth.md](auth.md#logging).
- `email` — every outgoing email from `sendEmail()` in `src/lib/email.ts`:
  `sent`, `failed` (after the retries ran out), `rate_limited` (one row per
  SMTP retry) and `not_sent` (the dev site and an unconfigured development
  server send nothing, but the row shows what would have gone out). Rows hold
  recipient, sender and subject, never the body — bodies carry reset, invite
  and verification links. Bulk jobs from `email-job-manager.ts` (QR tickets,
  form reminders) add `job_started` and `job_finished` / `job_failed` /
  `job_cancelled`, with counts and the admin who started or cancelled them.
  `/admin/email-queue` is the live, in-memory view of the same queue and is
  empty after a restart; the log is what survives.
- `cron` — one row per run of a scheduled endpoint (`sync_company_matches`,
  `form_reminders`), at `warn` when some items failed and `error` when the run
  did. A `form-reminders` dry run writes none.

Events anyone can trigger without signing in — a failed sign-in, a bad reset
or invite link — pass `capped: true`, which lets at most 30 per minute of each
reach the table, so a script cannot fill it. To log from another subsystem, call
`logSystemEvent()` with a new `source` and add it to `SYSTEM_LOG_SOURCES` so
the filter offers it. **Never log tokens, secrets or r-numbers** — the table is
readable by every admin.
