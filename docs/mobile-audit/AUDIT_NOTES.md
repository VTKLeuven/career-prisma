# Mobile Audit Notes — BR-72

**Date**: 2026-12-11  
**Branch**: wiskivbot/feat/br-72-mobile-ui

## Stack Map

| Component | Version/Details |
|-----------|-----------------|
| Framework | Next.js 16.1.6 (App Router, Turbopack) |
| React | 19 |
| Styling | Tailwind CSS 4, shadcn/ui (new-york variant) on Radix |
| Database | Prisma 7 + PostgreSQL 16 |
| Icons | lucide-react, @tabler/icons-react |

### Tailwind Breakpoints in Use

- **sm**: 640px (standard Tailwind)
- **md**: 768px (main mobile/desktop split)
- **lg**: 1024px (wider desktop layouts)

### Custom Variants (globals.css)

```css
@custom-variant touch (@media (hover: none));  /* Devices without hover */
@custom-variant roomy (@media (min-width: 640px) and (min-height: 600px));  /* Tables cap height only here */
```

### CSS Variables for Responsive Spacing

```css
/* Below 640px, inside .app-ui */
--card-px: 1rem;    /* Card horizontal padding */
--dialog-p: 1rem;   /* Dialog padding */
```

## Route Inventory

### Public Routes (Students + Visitors) — PRIORITY
| Route | File | Description |
|-------|------|-------------|
| `/` | `src/app/(public)/(site)/page.tsx` | Homepage |
| `/login` | `src/app/(public)/login/page.tsx` | Company login |
| `/student-login` | `src/app/(public)/student-login/client.tsx` | Student VTK SSO login |
| `/contact` | `src/app/(public)/(site)/contact/page.tsx` | Contact form |
| `/our-students` | `src/app/(public)/(site)/our-students/page.tsx` | Student showcase |
| `/vacancies` | `src/app/(public)/(site)/vacancies/page.tsx` | Job listings (DEV_ENVIRONMENT gated) |
| `/vacancies/[id]` | `src/app/(public)/(site)/vacancies/[id]/page.tsx` | Single vacancy |
| `/event/[eventName]` | `src/app/(public)/(site)/event/[eventName]/page.tsx` | Event landing page |
| `/event/[eventName]/[subPage]` | `...` | Floorplan, CV upload, matching |
| `/company/[companyName]` | `src/app/(public)/(site)/company/[companyName]/page.tsx` | Company profile |
| `/forms/[slug]` | `src/app/(public)/(site)/forms/[slug]/page.tsx` | Public forms |
| `/student/account` | `src/app/(public)/(site)/student/account/page.tsx` | Student settings |
| `/student/liked-companies` | `...` | Saved companies |
| `/student/registrations` | `...` | Event registrations |

### Company Dashboard Routes — PRIORITY
| Route | File | Description |
|-------|------|-------------|
| `/dashboard` | `src/app/(protected)/dashboard/page.tsx` | Dashboard home |
| `/dashboard/scans` | `src/app/(protected)/dashboard/scans/page.tsx` | Booth scan overview |
| `/dashboard/scans/event/[eventName]` | `...` | Per-event scans |
| `/dashboard/job-platform` | `...` | Job platform home |
| `/dashboard/job-platform/cv-book` | `...` | CV book access |
| `/dashboard/job-platform/vacancies` | `...` | Manage vacancies |
| `/dashboard/settings` | `...` | Company settings |
| `/dashboard/settings/information` | `...` | Company profile |
| `/dashboard/settings/users` | `...` | Team members |
| `/dashboard/online-interaction/*` | `...` | Social media, mailing |
| `/dashboard/order-drinks` | `...` | Event drink ordering |
| `/dashboard/shifter` | `...` | Shifter dashboard (students) |

### Admin Routes (Lower Priority)
| Route | File | Description |
|-------|------|-------------|
| `/admin` | `src/app/(protected)/admin/page.tsx` | Admin overview |
| `/admin/companies` | `...` | Company management |
| `/admin/events` | `...` | Event management |
| `/admin/forms/*` | `...` | Form builder |
| `/admin/cv-book/*` | `...` | CV book screening |
| + 20 more admin pages | `...` | Various admin tools |

## Navigation Components

### Public Site: `SiteHeader.tsx`
- **Desktop (md+)**: Horizontal nav bar with links + Events dropdown mega-menu
- **Mobile (<md)**: Scrolling horizontal link strip + hamburger menu
- **Issue**: Mobile nav links in a scrolling strip can be missed; hamburger reveals account actions but not main nav

### Protected Shell: `AppSidebar` + sidebar components
- **Desktop (md+)**: Fixed sidebar with collapsible sections
- **Mobile (<md)**: Offcanvas drawer (`collapsible="offcanvas"`)
- **Mobile rows**: 44px tall (`max-md:h-11` on nav rows)
- **Issue**: Complex nested navigation in a drawer; many sections to scroll through

## Per-Page Mobile Problem Audit

### CRITICAL — Horizontal Overflow Risk

1. **DataTable component** (`src/components/admin/DataTable.tsx:598-754`)
   - Tables have horizontal scroll with shadows below md
   - **Problem**: Users may not discover scrollable content
   - **Line 599**: `containerClassName={cn("min-h-0", containerClassName)}`

2. **Shifter Dashboard** (`src/app/(protected)/dashboard/shifter/client.tsx:586`)
   - `CardContent className="overflow-x-auto"` — table inside card
   - **Line 612-655**: Table cells with `whitespace-nowrap` causing overflow

3. **Floorplan filter buttons** (`src/app/(public)/(site)/event/[eventName]/[subPage]/floorplan-view.tsx:753-792`)
   - Fixed bottom bar on mobile with filter buttons
   - Multiple `whitespace-nowrap` buttons may overflow at 360px

### HIGH — Tap Target Issues (<44px)

1. **Row action buttons** (`src/components/admin/DataTable.tsx:999`)
   - `size-8` (32px) — below 44px minimum
   - Mitigated by `touch:` variant showing actions always

2. **Small icon buttons throughout**
   - `h-8 w-8 p-0` pattern seen in multiple places
   - Examples: `companies-section.tsx:2391`, `import-dialog.tsx:339`
   - Some have `max-md:size-11` fix, others don't

3. **Sidebar nav toggle** (`shell-header.tsx:132`)
   - Has `max-md:size-11` — correctly sized for mobile

### MEDIUM — Hover-Only Interactions

1. **Row actions visibility** (`DataTable.tsx:824-827`)
   - Hidden by default: `opacity-0 group-hover/row:opacity-100`
   - **Fixed**: `touch:opacity-100` variant added
   - Verify all hover patterns have touch fallback

2. **Sort button hint** (`DataTable.tsx:634`)
   - `opacity-0 group-hover/sort:opacity-60`
   - No touch fallback — sort hint invisible on mobile

### MEDIUM — Form Input Sizing

1. **Search input** (`DataTable.tsx:530`)
   - `className="h-9 pl-9 pr-9"` — height fine but may need larger touch target area
   - No explicit font-size; relies on Tailwind base (should be 16px+)

2. **Login forms**
   - Using standard shadcn Input component
   - Verify 16px+ font-size to prevent iOS zoom

### LOW — Layout Squeeze at Narrow Widths

1. **Toolbar buttons wrapping** (`DataTable.tsx:521`)
   - `flex flex-col gap-2 sm:flex-row sm:flex-wrap` — stacks on mobile, good

2. **Card padding** already responsive via `--card-px` variable

## Screenshots Status

**Screenshots could not be captured** — Playwright browsers are not installed in the npx cache on this machine. HTTP checks confirm all routes return 200.

To generate screenshots manually:
```bash
npx playwright install chromium
node /tmp/br72-screenshots.cjs
```

## Summary of Mobile Issues by Severity

| Severity | Count | Category |
|----------|-------|----------|
| Critical | 3 | Horizontal overflow on tables/buttons |
| High | 3 | Tap targets < 44px |
| Medium | 3 | Hover-only, input sizing |
| Low | 2 | Layout squeeze |

**Files with Most Issues**:
1. `src/components/admin/DataTable.tsx` — table overflow, row actions
2. `src/app/(protected)/dashboard/shifter/client.tsx` — table cells nowrap
3. `src/app/(public)/(site)/event/[eventName]/[subPage]/floorplan-view.tsx` — button overflow
4. `src/components/sidebar/nav-main.tsx` — tap target sizing (mostly ok)
5. `src/components/site/SiteHeader.tsx` — mobile nav discoverability
