# Mobile Redesign Plan — BR-72 (revision 2)

> **Status**: AWAITING APPROVAL before implementation
> **Date**: 2026-12-11
> **Audiences**: students & visitors, company reps, VTK admins
> **Constraint**: desktop (≥768px, Tailwind `md:`) stays pixel-identical

## What changed since revision 1

Revision 1 was rejected (Dopl, 2026-12-11 22:40 and 22:47):

> "I don't like the proposed design, I'd much rather have a mobile ui more like vtk.be"
>
> "the bar at the bottom to put all the nav buttons is not a design that I want […]
> vtk.be has decent mobile ui. so maybe take some inspiration from there? the admin
> ui in general needs to slim down, it's made to hold a bunch of different screens and
> setting windows, but it doesn't do this. So no need to have the same ui as the
> admin panel"

So this revision:

| Revision 1 | Revision 2 |
|---|---|
| Bottom tab bar on the public site, "More" tab | **No bottom bar, nothing fixed to the bottom of the screen.** A vtk.be-style top header with a menu button that drops a full-width menu panel |
| Company dashboard and admin keep the desktop sidebar as an off-canvas drawer + breadcrumb header | **The sidebar shell is not used on mobile at all.** Dashboard and admin get the same slim header + menu panel as the public site, just with a different menu |
| Floating action buttons, sticky bottom CTAs, swipe gestures | Dropped. Primary actions sit at the top of the page as full-width pill buttons |
| Horizontally scrolling chip strips (nav, filters) | Dropped. Chips wrap onto multiple lines, as on vtk.be's calendar |
| Per-page card grids for quick actions | vtk.be's "link row" list: title, one-line subtitle, arrow, hairline divider |
| Admin: "make all tables responsive" backlog | Admin is deliberately slimmed: a short list of tasks that work on a phone; heavy editors say "best on a larger screen" |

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
  (`0 24px 48px rgba(10,15,31,.35)`). Not a side drawer, not a bottom sheet.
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
- **No bottom navigation, no FAB.** The only thing ever pinned is the top header.

## 2. Design principles for career.vtk.be on mobile

1. **One mobile chrome for the whole app.** The same header + drop-down menu is
   used on the public site, the company dashboard, the shifter dashboard and
   admin. Only the menu's contents change with who you are and where you are.
2. **Nothing pinned except the header.** No bottom bar, FAB or sticky action bar.
   Bottom sheets only for transient detail (e.g. a booth on the floorplan).
3. **Lists, not grids.** Navigation and "what next" choices are link rows;
   data tables become stacked list rows.
4. **The admin panel's chrome does not come to mobile.** The sidebar, breadcrumb
   bar, ⌘K search button and "Viewing as" chip are desktop affordances. On a phone
   the menu panel replaces all of them.
5. **Desktop is untouched.** Every change is either a new `md:hidden` component
   or a `hidden md:*` on an existing desktop element (§7).
6. **Career palette, vtk.be shapes.** We keep VTK Career's yellow and logo and
   borrow vtk.be's navy for mobile chrome (see open question 1), its spacing,
   radii, rows, pills and page-header band.

## 3. The mobile header and menu (all audiences)

New component `MobileHeader` (`src/components/site/mobile-header.tsx`), rendered
`md:hidden`, used by both the public `SiteShell` and the protected layout.

```
┌──────────────────────────────────────┐
│ [VTK Career logo]          (👤) (☰) │  64px, sticky, navy, hairline bottom
└──────────────────────────────────────┘
```

- 20px gutters; logo left (the existing `career_blue.png`, inverted to white as
  the `dark` header variant already does).
- Round 44px buttons on the right (vtk.be uses 38px; we keep the audit's 44px
  touch minimum). **☰** toggles the menu and becomes **✕**. **👤** is the account
  button (behaviour per audience below).
- No language toggle (the site is English-only today).
- `position: sticky` instead of today's `fixed` floating pill, so content no longer
  needs top padding to clear it on mobile.

Menu panel (`MobileMenu`), opened by ☰:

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
- Body scroll is locked while open (vtk.be doesn't; our signed-in menus are
  taller than a screen, so the page behind would otherwise scroll).
- The section containing the current page starts expanded; the current row is
  marked (yellow tick + `aria-current="page"`).
- Closes on: link tap, route change, ✕, Escape, tap outside.
- `aria-expanded` / `aria-controls` on ☰; each accordion row is a `<button>`
  with `aria-expanded`.
- No search field for now (there is no site search; ⌘K exists only in the shell).
  Admin is the exception — see §6.

The menu's content comes from **one config per audience** (`mobile-menu.ts`),
built from the sources that already exist so nothing is duplicated:
public nav = `DEFAULT_NAV` + header events; dashboard = `data.navMain` in
`app-sidebar.tsx` (moved to a shared module); admin = `ADMIN_NAV_ITEMS`.

## 4. Students & visitors (public site)

### Header & menu
As in §3. Account button 👤:
- signed out → expands the menu scrolled to the login buttons;
- student → `/student/account`;
- company rep → `/dashboard`.

Signed-in student: the bottom of the menu becomes rows — *My account*,
*Liked companies*, *My registrations*, *Shifter dashboard* (shifters only),
*Contact*, *Log out* — instead of today's dropdown-inside-a-panel (which needed
the portal workaround at `SiteHeader.tsx:172`).

Event pages pass `navItems` (Floorplan / Matching / CV upload) today; on mobile
those become a **"This event"** section at the top of the menu, and also appear
on the page itself as link rows (below), so they are never hidden in a strip.

### Page header band
New `MobilePageHeader` (`md:hidden`) for inner pages: navy band, breadcrumb,
H1, optional one-line subtitle, 4px yellow bottom rule. Used on event, company,
vacancy, form, our-students and student pages. The desktop hero/heading stays
as is and gets `hidden md:block` where the two would duplicate.

```
┌──────────────────────────────────────┐
│ Events › VTK Jobfair                 │  13px muted breadcrumb
│ VTK Jobfair                          │  30px/600, tight tracking
│ Wed 11 March · Brabanthal, Leuven    │
├══════════════════════════════════════┤  4px yellow rule
```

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
- Footer (`src/components/Footer.tsx`): the existing groups, with small uppercase
  tracked labels as on vtk.be. Desktop footer unchanged.

### Event page (`/event/[eventName]`)
- Page header band (above).
- Link rows for the sub-pages: *Floorplan*, *Timetable*, *Matching*,
  *Upload your CV* — only those the event has (and only those
  `isDevEnvironment()` allows, as today).
- Timetable as a plain list; companies as a 2-column logo grid on white cards.

### Floorplan (`/event/[eventName]/floorplan`)
- Header band collapsed to breadcrumb + title to leave room for the map.
- Filter buttons (`floorplan-view.tsx:753`) move from the fixed bottom bar to
  **wrapping chips above the map** — this fixes the 360px overflow from the audit
  and removes a bottom-pinned element.
- Tapping a booth opens a bottom sheet with the company's name, logo and link.
  (A transient sheet, not navigation.)

### Company, vacancy, forms, student pages
Page header band + body in the vtk.be card style. Forms: full-width inputs at
16px (no iOS zoom), labels above, one pill submit button at the end of the form.

## 5. Company reps (company dashboard) — slimmed down

The dashboard has a handful of screens; on mobile it does not need the admin
panel's sidebar, breadcrumb bar, ⌘K button and "Viewing as" chip. It gets the
same header as the public site and its sections live in the menu:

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
- Link rows for the jobs reps actually do on a phone at the event:
  *Scan an attendee*, *My scans*, *CV Book*, *Vacancies*, *Order drinks*.
- "Discover our upcoming events" shrinks to text rows (it currently takes a
  full screen of placeholder image per event; see `baseline-mobile/rep-dashboard.png`).

### Scans
- "Scan attendee" as a full-width primary pill at the top of the page, "Export
  CSV" as an outline pill beside/below it. No sticky or floating button.
- Scans as list rows (name, study · year, event · time), tap for details.

### CV Book, Vacancies
- List rows; filters behind a "Filters" disclosure that opens wrapping chips.
- Download/favourite as 44px icon buttons on the row.

### Settings
- `/dashboard/settings` on mobile is a link-row index (Company information,
  Users, Billing). Each page is a single-column form, save button at the end.

### Shifter dashboard (students who are shifters)
Same header; menu = *Shifter dashboard*, *Back to the site*, account rows.
The `whitespace-nowrap` table (`shifter/client.tsx:612`) becomes list rows.

## 6. Admins — slimmed down

Admin on a phone is for quick look-ups and triage at an event, not for building
events. So mobile admin is deliberately narrow:

- **Menu** = the six `ADMIN_NAV_GROUP_ORDER` groups as accordion rows, items from
  `ADMIN_NAV_ITEMS` (single source of truth, as today), *Pending approvals*
  badge kept. Because 24 items is a lot for a menu, admin is the one audience
  whose menu gets a filter field on top (it filters the same list the ⌘K palette
  uses). Footer rows: *Company dashboard*, *Feedback / IT support*, *Log out*.
- **`/admin` overview** on mobile: the grouped link rows (vtk.be footer style)
  instead of the card grid.
- **Made to work on mobile** (list rows, full-width actions): Pending approvals,
  Check-ins, Companies (search + detail), Students (search), Email queue,
  System status.
- **Everything else stays usable but is not redesigned.** Heavy editors —
  floorplan, zones & booths, form builder, signage, event pages & timetables,
  career options & sales — show a one-line notice at the top on mobile:
  "This editor works best on a larger screen." No blocking, no redirect.
- **DataTable** (`src/components/admin/DataTable.tsx`): one change benefits every
  admin and dashboard table — below `md` it renders each row as a stacked list
  row. Columns opt in with a `mobile` meta (`"title" | "meta" | "hidden"`); a
  table without the meta keeps today's horizontal scroll, so nothing breaks while
  pages are migrated. The desktop table code path is not touched.

## 7. Keeping desktop unchanged

- **Public**: `SiteShell` renders `<MobileHeader>` (`md:hidden`) and wraps the
  existing `<SiteHeader>` in `hidden md:block`. The mobile strip and mobile panel
  inside `SiteHeader` become dead code on mobile and are removed in the same PR
  — they only ever rendered below `md`.
- **Protected**: the layout renders `<MobileHeader>` (`md:hidden`);
  `<ShellHeader>` gets `hidden md:flex`. The shadcn sidebar already switches to a
  Sheet below 768px (`useIsMobile`, same breakpoint as `md`); on mobile nothing
  opens it any more.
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
- [ ] `npm run build` green.

## 8. Shared components

| Component | Purpose | Location |
|---|---|---|
| `MobileHeader` | Sticky navy header: logo, 👤, ☰/✕ | `src/components/site/mobile-header.tsx` |
| `MobileMenu` | Drop-down panel, accordion rows, account block | `src/components/site/mobile-menu.tsx` |
| `mobile-menu.ts` | Menu configs: public / dashboard / shifter / admin, built from existing nav sources | `src/components/site/mobile-menu.ts` |
| `MobilePageHeader` | Navy band: breadcrumb, H1, subtitle, yellow rule | `src/components/site/mobile-page-header.tsx` |
| `LinkRows` | vtk.be link rows: title, subtitle, arrow, hairlines | `src/components/ui/link-rows.tsx` |
| `DatePin` | Yellow date pin for event cards | `src/components/ui/date-pin.tsx` |
| `BottomSheet` | Transient detail only (floorplan booth) | `src/components/ui/bottom-sheet.tsx` |
| DataTable `mobile` meta | Rows → stacked list rows below `md` | `src/components/admin/DataTable.tsx` |

Not built (from revision 1): `MobileTabBar`, `StickyActionBar`, FAB, horizontal
`FilterChips` strip.

## 9. Implementation order — one reviewable PR each

| PR | Title | Contains |
|---|---|---|
| 1 | `feat(mobile): vtk.be-style header and menu (public)` | `MobileHeader`, `MobileMenu`, public menu config, tokens; old mobile strip/panel removed |
| 2 | `feat(mobile): same header for dashboard, shifter and admin` | Protected layout uses `MobileHeader`; dashboard / shifter / admin menu configs; `ShellHeader` desktop-only |
| 3 | `feat(mobile): public page patterns` | `MobilePageHeader`, `LinkRows`, `DatePin`; home, event, floorplan chips + booth sheet, company, vacancy, forms, student pages, footer |
| 4 | `feat(mobile): company dashboard pages` | Dashboard home, scans, CV book, vacancies, settings index, order drinks, shifter list |
| 5 | `feat(mobile): admin slim-down` | DataTable list mode, `/admin` grouped rows, the six triage pages, "larger screen" notice on editors |

PRs 1–2 change how every page *feels* on a phone and are the ones to judge the
direction on; 3–5 are page work on top. The audit fixes (tap targets, sort hint
without hover, 16px inputs, floorplan overflow) land in the PR that touches each
file.

## Open questions

1. **Navy**: use vtk.be's navy `#0e1a36` for the mobile header, menu and page
   bands (recommended — it makes the jump from vtk.be's Career menu seamless), or
   stay with Career's own `vtk-blue-darker` `#062d52`?
2. **Account button** for signed-out visitors: open the menu at the login buttons
   (proposed), or go straight to `/student-login` as vtk.be does with its own login?
3. **Admin scope**: is the list of six "works on a phone" admin pages right, or are
   there others you use at events (e.g. Shifters, Drinks)?
4. **Light pages**: vtk.be pages are a pale `#eff2f8` paper under a navy band.
   Should mobile body backgrounds follow (recommended for the public site), or stay
   white as today?
