# Mobile Redesign Plan — BR-72 (revision 3)

> **Status**: AWAITING APPROVAL before implementation
> **Date**: 2026-12-12
> **In scope**: mobile UI for (A) the company dashboard, (B) student pages, (C) public pages
> **Constraint**: desktop (≥768px, Tailwind `md:`) stays pixel-identical

## Revision 3 — what changed and why

Revision 2 still drew comments on the ticket. The reviewer's latest reply
(Dopl, 2026-12-12 00:16Z):

> "okey ignore all everything about the bottom nav bar. Have claude take a look at
> the "career-prisma redesign" artifact. It can ignore all the designs for a pc
> layout and for the "day of app" but have it try to recreate the mobile UI far the
> company dashboard, student pages and public pages for mobile"

What this revision does with that:

| Revision 2 | Revision 3 |
|---|---|
| Plan organised by audience, including admins and shifters | Plan organised by the **three tracks the reviewer named**: company dashboard (§4), student pages (§5), public pages (§6). Each is a first-class section with its own page list and PR(s) |
| Mentions of a bottom bar, and what replaced it | **Removed everywhere.** The plan now describes only what we build: a top header with a drop-down menu |
| Admin slim-down (§6 of rev 2) | **Deferred** — not one of the three tracks. Kept in Appendix A so the research isn't lost |
| Event-day pieces: floorplan booth sheet, shifter dashboard, booth/attendant pages | **Out of scope** as "day of app" — listed in Appendix B, not designed further |
| Desktop strategy | Unchanged as a *constraint* (§7: desktop must not move). No desktop *redesign* is in scope |
| 4 open questions, blocking | Still open, each with a recommended default we proceed with unless told otherwise |

**About the artifact.** The "career-prisma redesign" artifact lives on claude.ai
and can't be opened from the machine this plan was written on. This revision
therefore works from the reviewer's comment plus the vtk.be study (§1). If the
artifact's mobile screens differ from what is drawn here (layout of a page, menu
contents, card styles), they win: paste screenshots or the relevant parts into the
ticket and the affected track is adjusted before its PR, without re-planning the
others. The shared header/menu (§3) is the part most worth checking against it
first, since every track sits on it.

### Out of scope for this revision (one-line pointers)

- **Bottom navigation bar**: dropped entirely, as the reviewer asked twice.
- **PC / desktop layout designs** from the artifact: not being done now. §7 only
  guarantees desktop does not change.
- **"Day of app"** (event-day) designs: not being done now. See Appendix B for
  which existing pages that covers.
- **Admin mobile slim-down**: deferred, not requested in this reply. Research
  in Appendix A. Admin keeps its current mobile behaviour untouched.

### Revision history

- **Rev 1** (2026-12-11) — rejected: "I'd much rather have a mobile ui more like
  vtk.be"; the admin UI "needs to slim down … no need to have the same ui as the
  admin panel".
- **Rev 2** (2026-12-11) — vtk.be-style header and menu; dashboard and admin
  share it; vtk.be link rows, cards and page bands.
- **Rev 3** (this) — scoped to the three tracks above.

## 1. What vtk.be does on mobile (studied 2026-12-11)

Measured with Playwright on `https://www.vtk.be` at 390×844 (iPhone UA, touch),
home page plus `/career/intern-for-a-day` and `/kalender`. Screenshots were taken
for study only and are not committed (third-party photos).

### Navigation
- **Header**: full-bleed, `position: sticky; top: 0`, solid navy `#0e1a36`,
  64px tall, 1px hairline bottom border (`rgba(255,255,255,.08)`), 20px side
  padding. No floating pill, no blur, no shadow.
- **Left**: the VTK logo, light on navy. **Right**: a cluster of round buttons —
  menu (hamburger), NL/EN, account. Round buttons are 38px, `border-radius: 999px`,
  `rgba(255,255,255,.12)` fill, 1px translucent border.
- **Menu**: the hamburger turns into an ✕ and drops a **full-width panel** directly
  under the header (`position: fixed; top: 65px`), same navy, deep shadow
  (`0 24px 48px rgba(10,15,31,.35)`). Not a side drawer.
- **Inside the panel**: a pill-shaped search field on top, then one row per
  section — 51px tall, 16px/500 text, hairline dividers, a chevron on the right
  that expands the section **in place** (accordion). Child links are indented,
  14.5px, muted (`#b7c0dc`), each with a short **yellow tick** on the left.
- vtk.be's own "Career" section links straight into career.vtk.be (`/contact`,
  `/event/vtk-jobfair`, `/vacancies`), so students go back and forth between the
  two sites. Matching vtk.be's chrome makes that hand-off feel like one site.

### Layout & components
- **Page header band** (inner pages): navy band holding a breadcrumb
  ("Career › Intern for a Day"), H1 (28–32px, weight 500–600, tight negative
  letter-spacing), then a **4px yellow rule** as the band's bottom edge. Body on a
  pale paper background (`#eff2f8`).
- **Link rows** (home page, under the hero): each row is a bold title, a one-line
  muted subtitle and a → arrow, separated by hairlines. This replaces a grid of
  tiles and is the main "what can I do here" pattern.
- **Section headings**: large (36px, weight 600, −0.03em), short, often ending in a
  full stop ("Nieuws.", "Openingsuren."), with a small meta line and an underlined
  text link beside it ("6 gepland · volledige kalender").
- **Cards**: white, 18px radius, 1px hairline border (`rgba(14,26,54,.1)`), no
  shadow, full width minus 20px gutters. Image on top, a **yellow date pin**
  (58px rounded square: weekday / day / month) overlapping the image's corner,
  title underlined in yellow, one muted meta line, small 32px icon actions.
- **Buttons**: pills (`border-radius: 999px`), 38–40px tall, 14px/500–600.
  Primary is dark-on-light or light-on-dark; secondary is outlined.
- **Filters**: pill chips with a coloured dot that **wrap** onto several lines;
  view switches are a small segmented control.
- **Footer**: single column, groups headed by small uppercase tracked labels
  (STUDIE, SERVICE, COMMUNITY) with plain text links beneath.
- **Type & colour**: Inter, 16px/24px body; navy `#0e1a36`, ink `#0a0f1f`,
  paper `#eff2f8`, yellow `#ffd23f`, muted `#5c667f`. Bands alternate navy and paper.
- The only thing ever pinned to the screen is the top header.

## 2. Design principles

1. **One mobile chrome for all three tracks.** The same header + drop-down menu
   on the public pages, the student pages and the company dashboard. Only the
   menu's contents change with who you are.
2. **Only the header is pinned.** No floating buttons or sticky action bars;
   primary actions sit at the top of the page as full-width pill buttons.
3. **Lists, not grids.** Navigation and "what next" choices are vtk.be link
   rows; data tables become stacked list rows.
4. **The back-office chrome does not come to the dashboard on mobile.** The
   sidebar, breadcrumb bar, ⌘K button and "Viewing as" chip are desktop
   affordances. On a phone the menu panel replaces all of them.
5. **Desktop is untouched.** Every change is a new `md:hidden` component or a
   `hidden md:*` on an existing desktop element (§7).
6. **Career palette, vtk.be shapes.** VTK Career's yellow and logo, vtk.be's
   navy for the mobile chrome (open question 1), its spacing, radii, rows, pills
   and page-header band. Filter chips wrap; nothing scrolls sideways.

## 3. Shared foundation — the mobile header and menu

Built once, used by all three tracks. New component `MobileHeader`
(`src/components/site/mobile-header.tsx`), rendered `md:hidden`.

```
┌──────────────────────────────────────┐
│ [VTK Career logo]          (👤) (☰) │  64px, sticky, navy, hairline bottom
└──────────────────────────────────────┘
```

- 20px gutters; logo left (the existing `career_blue.png`, inverted to white as
  the `dark` header variant already does).
- Round 44px buttons on the right (vtk.be uses 38px; we keep the audit's 44px
  touch minimum). **☰** toggles the menu and becomes **✕**. **👤** is the account
  button (target per track below).
- No language toggle (the site is English-only today).
- `position: sticky` instead of today's `fixed` floating pill, so content no longer
  needs top padding to clear it on mobile.

Menu panel (`MobileMenu`), opened by ☰ — public example:

```
┌──────────────────────────────────────┐
│ [VTK Career logo]          (👤) (✕) │
├──────────────────────────────────────┤
│ Home                                 │  52px rows, 16px/500
│ ──────────────────────────────────── │  hairline dividers
│ Events                             ⌄ │  accordion
│   ▏ VTK Jobfair · 11 Mar             │  yellow tick, muted, 15px
│   ▏ Career Day · 12 Mar              │
│   ▏ All events                       │
│ ──────────────────────────────────── │
│ Our students                       → │
│ ──────────────────────────────────── │
│ Vacancies                          → │
│ ──────────────────────────────────── │
│ Contact                            → │
│                                      │
│ ( Student login )  ( Company login ) │  pill buttons
│                                      │
│ ← vtk.be                             │  small muted link
└──────────────────────────────────────┘
```

Behaviour:
- Drops from under the header, full width, navy, vtk.be's shadow; scrolls inside
  itself (`max-height: calc(100dvh - 64px)`, `overscroll-contain`).
- Body scroll is locked while open (vtk.be doesn't; the signed-in menus are
  taller than a screen, so the page behind would otherwise scroll).
- The section containing the current page starts expanded; the current row is
  marked (yellow tick + `aria-current="page"`).
- Closes on: link tap, route change, ✕, Escape, tap outside.
- `aria-expanded` / `aria-controls` on ☰; each accordion row is a `<button>`
  with `aria-expanded`.
- No search field (there is no site search; ⌘K exists only in the shell).

Menu content comes from **one config per audience** (`mobile-menu.ts`), built
from the sources that already exist so nothing is duplicated:

| Menu | Used by | Built from |
|---|---|---|
| public | Track C, signed-out visitors | `DEFAULT_NAV` + header events |
| student | Track B, signed-in students | public menu + student account rows (§5) |
| dashboard | Track A, company reps | `data.navMain` in `app-sidebar.tsx` / `loadSidebarData`, moved to a shared module |

`MobilePageHeader` (`src/components/site/mobile-page-header.tsx`, `md:hidden`)
is the other shared piece: navy band, breadcrumb, H1, optional one-line subtitle,
4px yellow bottom rule. The desktop heading it duplicates gets `hidden md:block`.

```
┌──────────────────────────────────────┐
│ Events › VTK Jobfair                 │  13px muted breadcrumb
│ VTK Jobfair                          │  30px/600, tight tracking
│ Wed 11 March · Brabanthal, Leuven    │
├══════════════════════════════════════┤  4px yellow rule
```

## 4. Track A — Company dashboard (mobile)

Routes: everything under `/dashboard` except `/dashboard/shifter` (day-of,
Appendix B). The dashboard is a handful of screens; on mobile it drops the
sidebar shell and gets the shared header, its sections living in the menu:

```
┌──────────────────────────────────────┐
│ [VTK Career logo]          (👤) (✕) │
├──────────────────────────────────────┤
│ TechnoBel                            │  company name, muted label
│ ──────────────────────────────────── │
│ Overview                           → │
│ Scans                              ⌄ │
│   ▏ All scans                        │
│   ▏ Career Day                       │
│ Job platform                       ⌄ │
│   ▏ CV Book                          │
│   ▏ Vacancies                        │
│ Online interaction                 ⌄ │
│ Order drinks                       → │  only when enabled
│ Settings                         ⚠ ⌄ │  warning kept from sidebar
│ ──────────────────────────────────── │
│ Your public company page           → │
│ Admin                              → │  admins only
│ ( Log out )                          │
└──────────────────────────────────────┘
```

👤 goes to *Settings › Company information*. The sidebar's logic (event scan
links, page-image warning, ordering visibility, alphabetical order) is reused,
not rewritten: the menu config is derived from the same data.

### Dashboard home (`/dashboard`)
- Page header band: "Hi, TechnoBel" + next event line.
- Next event as a vtk.be card with the yellow date pin, booth and hours.
- Link rows for what reps do on a phone: *My scans*, *CV Book*, *Vacancies*,
  *Order drinks*, *Company information*.
- "Discover our upcoming events" shrinks to text rows (it currently takes a
  full screen of placeholder image per event; see `baseline-mobile/rep-dashboard.png`).

### Scans (`/dashboard/scans`, `/scans/all`, `/scans/event/[eventName]`)
- "Export CSV" as an outline pill at the top of the page.
- Scans as list rows (name, study · year, event · time), tap for details.
- The live camera "scan an attendee" flow and the scanned-attendee page are
  event-day (Appendix B); the list of scans you review afterwards is in scope.

### Job platform (`/dashboard/job-platform`, CV Book, Vacancies)
- Job platform index as link rows.
- CV Book and Vacancies as list rows; filters behind a "Filters" disclosure that
  opens wrapping chips. Download/favourite as 44px icon buttons on the row.
- Vacancy create/edit: single-column form, 16px inputs, one pill save at the end.
- The vacancies list is a `DataTable`: it gets the opt-in `mobile` column meta
  (`"title" | "meta" | "hidden"`) so rows render as stacked list rows below `md`.
  Tables without the meta keep today's horizontal scroll, so admin tables are
  unaffected; the desktop table code path is not touched.

### Online interaction, order drinks, schedules, matching, onboarding
- Index pages as link rows; forms single-column with labels above and a pill
  submit at the end. Order drinks: the drink list as rows with 44px +/− steppers.

### Settings (`/dashboard/settings/*`)
- `/dashboard/settings` on mobile is a link-row index (Company information,
  Users, Billing). Each page is a single-column form, save button at the end.
  The page-image warning stays visible on the Company information row.

### Shell change (protected layout)
Admin and dashboard share `src/app/(protected)/layout.tsx`. Because admin is
out of scope, the mobile chrome is switched per route: a small client wrapper
reads `usePathname()`; under `/dashboard` it renders `MobileHeader` (`md:hidden`)
and hides `ShellHeader` below `md`. Under `/admin` nothing changes — today's
mobile shell (sidebar as a Sheet, `ShellHeader`) stays exactly as it is.

## 5. Track B — Student pages (mobile)

Routes: `/student/account`, `/student/liked-companies`, `/student/registrations`,
`/student/study-details`, `/student-login`, `/verify-student`,
`/student-reset-password`, and the event CV-upload sub-page.

### Signed-in student menu
The bottom of the public menu becomes account rows — *My account*,
*Study details*, *Liked companies*, *My registrations*, *Log out* — instead of
today's dropdown-inside-a-panel (which needed the portal workaround at
`SiteHeader.tsx:172`). 👤 goes to `/student/account`. (Shifters also see a
*Shifter dashboard* row; the shifter dashboard itself is Appendix B.)

### Account pages
- Page header band ("My account", "Liked companies", …) with breadcrumb
  *Account › …*.
- `/student/account`: a link-row index to the other account pages, then the
  account details as a single-column form.
- Liked companies: list rows (logo, name, one meta line, 44px unlike button).
- Registrations: vtk.be event cards with the yellow date pin, one per event,
  registration status as a pastel pill.
- Study details: single-column form, 16px inputs (no iOS zoom), labels above,
  one pill save at the end.

### Login, verify, reset
- Full-height paper page under the shared header; one white card, the VTK SSO
  button as a full-width primary pill, help text beneath.

### CV upload (event sub-page)
- Page header band (*Events › VTK Jobfair › Upload your CV*); the upload control
  as a full-width card with a 44px button; status as a pastel pill.

## 6. Track C — Public pages (mobile)

Routes: `/`, `/event`, `/event/[eventName]` and its speakers / matching
sub-pages, `/company/[companyName]`, `/vacancies`, `/vacancies/[id]`,
`/our-students`, `/contact`, `/forms/*`, `/terms`, and the company auth pages
(`/login`, `/register`, `/reset-password`, `/accept-invite`).

### Header & menu
As in §3. 👤 for signed-out visitors expands the menu at the login buttons
(open question 2); for a company rep it goes to `/dashboard`.

Event pages pass `navItems` (Matching / CV upload) today; on mobile those
become a **"This event"** section at the top of the menu and also appear on the
page itself as link rows, so they are never hidden in a strip.

### Home (`/`)
- Hero: kept, but shorter on mobile (headline + one CTA, no second button row).
- Directly under it, vtk.be's **link rows**:

```
│ Upcoming events                    → │
│ VTK Jobfair on 11 March              │
│ ──────────────────────────────────── │
│ Our students                       → │
│ Who you'll meet at our events        │
│ ──────────────────────────────────── │
│ For companies                      → │
│ Log in, scans, CV book, vacancies    │
```

- "Upcoming events." section: vtk.be card (white, 18px radius, hairline, image,
  yellow date pin, title, one meta line). "All events" becomes the underlined
  text link beside the heading rather than a full-width outline button.

### Events (`/event`, `/event/[eventName]`, speakers, matching)
- Events list: vtk.be cards with the date pin.
- Event page: page header band; link rows for the sub-pages the event has
  (*Matching*, *Upload your CV*, *Speakers*), respecting `isDevEnvironment()`
  as today; timetable as a plain list; companies as a 2-column logo grid on
  white cards.
- Speaker page: header band, photo, bio as body text.
- Matching: list rows, filters as wrapping chips.

### Company page, vacancies, our students
- Company page: header band (name + sector line), logo card, body in vtk.be card
  style, vacancies as link rows.
- Vacancies (dev-gated, as today): filters behind a "Filters" disclosure with
  wrapping chips; vacancies as list rows; vacancy page with header band and a
  full-width contact pill at the end of the text.
- Our students: header band, stats and sections as stacked cards.

### Forms, contact, terms, company auth
- Forms and contact: full-width inputs at 16px, labels above, one pill submit
  at the end of the form.
- Terms: header band + readable body text (16px/24px, 20px gutters).
- Company login / register / reset / accept-invite: same single-card layout as
  the student login (§5).

### Footer
`src/components/Footer.tsx`: the existing groups in one column, with small
uppercase tracked labels as on vtk.be. Desktop footer unchanged.

## 7. Keeping desktop unchanged

This is a constraint, not a desktop design: nothing in this plan changes what a
≥768px screen shows.

- **Public & student**: `SiteShell` renders `<MobileHeader>` (`md:hidden`) and
  wraps the existing `<SiteHeader>` in `hidden md:block`. The mobile strip and
  mobile panel inside `SiteHeader` become dead code and are removed in the same
  PR — they only ever rendered below `md`.
- **Dashboard**: see §4 "Shell change". The shadcn sidebar already switches to a
  Sheet below 768px (`useIsMobile`, same breakpoint as `md`); on dashboard
  pages nothing opens it on mobile any more. Admin: untouched.
- **Page-level**: new mobile blocks are `md:hidden`; any desktop block they
  replace gets `hidden md:block`. No existing class without a breakpoint prefix
  is edited.
- **Tokens** are scoped to mobile: `@media (max-width: 767px)` in `globals.css`
  defines `--m-header-h: 64px`, `--m-gutter: 20px`, `--m-row-h: 52px`,
  `--m-card-radius: 18px`, plus a `--color-vtk-navy` theme colour (a new token
  changes nothing that doesn't use it).
- **Fonts**: unchanged (Geist on the public site, Inter in the shell). vtk.be is
  Inter; switching the public site would change desktop.

Checks on every PR:
- [ ] Desktop screenshots at 1280×800 pixel-compare equal to
      `docs/mobile-audit/baseline-desktop/` (same script, `/tmp/br72-shots.cjs`
      moved into the repo as a dev script).
- [ ] Also checked at 768px (first desktop width) for each changed page.
- [ ] Mobile before/after at 390px and 360px; no horizontal scroll.
- [ ] Tap targets ≥ 44px, inputs ≥ 16px, no hover-only controls.
- [ ] Admin pages unchanged at 390px (they are out of scope).
- [ ] `npm run build` green.

## 8. Shared components

| Component | Purpose | Used by | Location |
|---|---|---|---|
| `MobileHeader` | Sticky navy header: logo, 👤, ☰/✕ | A, B, C | `src/components/site/mobile-header.tsx` |
| `MobileMenu` | Drop-down panel, accordion rows, account block | A, B, C | `src/components/site/mobile-menu.tsx` |
| `mobile-menu.ts` | Menu configs: public / student / dashboard, built from existing nav sources | A, B, C | `src/components/site/mobile-menu.ts` |
| `MobilePageHeader` | Navy band: breadcrumb, H1, subtitle, yellow rule | A, B, C | `src/components/site/mobile-page-header.tsx` |
| `LinkRows` | vtk.be link rows: title, subtitle, arrow, hairlines | A, B, C | `src/components/ui/link-rows.tsx` |
| `DatePin` | Yellow date pin for event cards | A, B, C | `src/components/ui/date-pin.tsx` |
| DataTable `mobile` meta | Opt-in: rows → stacked list rows below `md` | A (vacancies) | `src/components/admin/DataTable.tsx` |

## 9. Implementation order — one reviewable PR each

| PR | Title | Contains |
|---|---|---|
| 1 | `feat(mobile): vtk.be-style header and menu` | `MobileHeader`, `MobileMenu`, public + student menu configs, tokens, `SiteShell` wiring; old mobile strip/panel removed |
| 2 | `feat(mobile): public pages` (Track C) | `MobilePageHeader`, `LinkRows`, `DatePin`; home, events list, event page + speakers/matching, company, vacancies, our students, contact, forms, terms, company auth pages, footer |
| 3 | `feat(mobile): student pages` (Track B) | Student account menu rows; account, liked companies, registrations, study details, login/verify/reset, CV upload |
| 4 | `feat(mobile): company dashboard shell` (Track A) | Dashboard menu config (shared with the sidebar data), per-route chrome switch in the protected layout, `ShellHeader` hidden below `md` on `/dashboard` only |
| 5 | `feat(mobile): company dashboard pages` (Track A) | Dashboard home, scans lists, job platform + CV book + vacancies (DataTable `mobile` meta), online interaction, order drinks, schedules/matching/onboarding, settings index + forms |

PR 1 is the one to judge the direction on — every track sits on it, and it is
where the artifact's mobile screens are most worth comparing first. PRs 2–5 are
page work on top and can be reordered (e.g. dashboard before student pages) if
the reviewer prefers. The audit fixes (tap targets, sort hint without hover,
16px inputs) land in the PR that touches each file.

## Open questions

The reviewer has not answered these. None of them blocks the work: each has a
recommended default that implementation proceeds with unless told otherwise.

1. **Navy**: use vtk.be's navy `#0e1a36` for the mobile header, menu and page
   bands, or stay with Career's own `vtk-blue-darker` `#062d52`?
   **Default: vtk.be navy `#0e1a36`** — it makes the jump from vtk.be's Career
   menu seamless, and it is one token (`--color-vtk-navy`) to change later.
   *User has not answered; proceeding with default unless told otherwise.*
2. **Account button** for signed-out visitors: open the menu at the login
   buttons, or go straight to `/student-login` as vtk.be does with its own login?
   **Default: open the menu at the login buttons** — the site has two logins
   (student and company), so sending everyone to the student one would strand
   company reps. *User has not answered; proceeding with default unless told
   otherwise.*
3. **Admin scope**: when admin is picked up (deferred, Appendix A), is the list
   of six "works on a phone" admin pages right, or are there others used at
   events (e.g. Shifters, Drinks)? **Default: the six pages listed in Appendix A**
   — moot for this revision since admin is out of scope. *User has not answered;
   proceeding with default unless told otherwise.*
4. **Light pages**: vtk.be pages are a pale `#eff2f8` paper under a navy band.
   Should mobile body backgrounds follow, or stay white as today?
   **Default: paper `#eff2f8` on public and student pages; the dashboard keeps
   its existing grey canvas** (already close, and shared with desktop).
   *User has not answered; proceeding with default unless told otherwise.*

---

## Appendix A — Admin mobile slim-down (deferred, not in this revision)

Researched in revision 2; not requested in the reviewer's 2026-12-12 reply, so
not being built now. Admin keeps its current mobile behaviour. Kept for when it
is picked up:

- **Menu**: the six `ADMIN_NAV_GROUP_ORDER` groups as accordion rows of the same
  `MobileMenu`, items from `ADMIN_NAV_ITEMS`, *Pending approvals* badge kept, a
  filter field on top (24 items is a lot). Footer rows: *Company dashboard*,
  *Feedback / IT support*, *Log out*.
- **`/admin` overview**: grouped link rows instead of the card grid.
- **Made to work on mobile**: Pending approvals, Check-ins, Companies (search +
  detail), Students (search), Email queue, System status.
- **Heavy editors** (floorplan, zones & booths, form builder, signage, event
  pages & timetables, career options & sales): a one-line "This editor works
  best on a larger screen." notice, no blocking.
- **DataTable**: the `mobile` column meta built in Track A is reused per admin
  table.

## Appendix B — "Day of app" (event-day), out of scope

The reviewer asked to ignore the artifact's "day of app" designs. On the
existing site that is taken to mean the pages used live at the event; they get
the shared header automatically where they sit inside the public or dashboard
shell, but no page redesign now:

- `/event/[eventName]/floorplan` (dev-gated) — incl. the booth detail and the
  filter bar; the audit's 360px overflow there stays a known issue for that work.
- `/booth/[id]` (booth QR, drink ordering at the booth).
- `/attendant/[uuid]` and the live "scan an attendee" camera flow.
- `/dashboard/shifter` (shifter dashboard, incl. its `whitespace-nowrap` table
  at `shifter/client.tsx:612`).
- `/screen/*` (signage screens — not a phone UI).

If any of these is not what the artifact meant by "day of app", say so and it
moves into the matching track.
