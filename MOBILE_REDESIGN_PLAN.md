# Mobile Redesign Plan — BR-72

> **Status**: AWAITING APPROVAL before implementation  
> **Date**: 2026-12-11  
> **Target**: Company reps (primary) + Students (secondary)  
> **Constraint**: Desktop (≥768px / `md:` breakpoint) must remain pixel-identical

---

## 1. Mobile Navigation Model

### Current State
- **Public site**: Horizontal scrolling nav strip + hamburger menu that shows only account actions
- **Protected shell**: Offcanvas sidebar drawer with nested collapsible sections

### Proposed Mobile Navigation

#### Public Site (Students + Visitors)
Replace the scrolling strip + partial hamburger with a **bottom tab bar** (iOS/Android native pattern):

```
┌────────────────────────────────────────┐
│  [VTK Career logo]              [👤]   │  ← Sticky header (slim)
├────────────────────────────────────────┤
│                                        │
│            Page content                │
│                                        │
├────────────────────────────────────────┤
│  🏠    📅    👥    💼    ☰             │  ← Bottom tab bar (safe-area aware)
│ Home Events Students Jobs  More        │
└────────────────────────────────────────┘
```

**Rationale**:
- Thumb-reachable navigation (bottom of screen)
- Always visible → no hidden hamburger
- Matches mental model from native apps
- "More" reveals: Contact, Login/Account, Admin (if applicable)

**Technical approach**:
- New `MobileTabBar.tsx` component, rendered via `md:hidden`
- Existing `SiteHeader.tsx` unchanged on desktop
- Uses `pb-safe` / `env(safe-area-inset-bottom)` for notch devices

#### Protected Shell (Company Dashboard + Admin)
Keep the offcanvas sidebar but improve it:

```
┌────────────────────────────────────────┐
│  ☰  Dashboard                   [rep]  │  ← Sticky header with drawer toggle
├────────────────────────────────────────┤
│                                        │
│         Page content (cards)           │
│                                        │
│                                        │
├────────────────────────────────────────┤
│  [Quick action FAB or sticky CTA]      │  ← Context-dependent
└────────────────────────────────────────┘
```

**Improvements**:
1. **Flatter navigation**: Show only top-level items; tap to drill in rather than nested accordions
2. **Quick actions**: Floating action button for primary action (e.g., "New scan", "Order drinks")
3. **Swipe to close**: Enable touch gestures on the drawer

---

## 2. Per-Page Problems + Proposed Mobile Layout

### 2.1 Homepage (`/`)

**Current problems**:
- Hero section with large text may overflow
- Event cards in a horizontal scroll can be missed
- CTA buttons too close together

**Proposed layout**:
```
┌────────────────────────────────────────┐
│ [Hero: stacked, text-center]           │
│  VTK Career                            │
│  Connect with engineering talent       │
│  [Primary CTA]                         │
├────────────────────────────────────────┤
│ Upcoming Events                        │
│ ┌──────────┐ ┌──────────┐             │
│ │ Event 1  │ │ Event 2  │  ← Cards    │
│ └──────────┘ └──────────┘             │
│ [View all events →]                    │
├────────────────────────────────────────┤
│ [Bottom tab bar]                       │
└────────────────────────────────────────┘
```

**Files**: `src/app/(public)/(site)/page.tsx`, `home-client.tsx`

### 2.2 Event Page (`/event/[eventName]`)

**Current problems**:
- Sub-page navigation (Floorplan, CV Upload, Matching) hidden in header
- Floorplan filter buttons overflow at narrow widths (floorplan-view.tsx:760+)
- Company logos grid too small on mobile

**Proposed layout**:
```
┌────────────────────────────────────────┐
│ [Event hero - shorter on mobile]       │
├────────────────────────────────────────┤
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐   │  ← Horizontal scroll
│ │Floor │ │CV    │ │Match │ │Guide │   │     action chips
│ └──────┘ └──────┘ └──────┘ └──────┘   │
├────────────────────────────────────────┤
│ About this event                       │
│ [Timetable - collapsible]              │
│ [Companies - 2-col grid]               │
├────────────────────────────────────────┤
│ [Sticky "Register" CTA]                │
└────────────────────────────────────────┘
```

**Files**: `src/app/(public)/(site)/event/[eventName]/page-client.tsx`, `sub-page-header.tsx`

### 2.3 Floorplan View (`/event/[name]/floorplan`)

**Current problems**:
- Filter bar fixed at bottom with potential overflow (floorplan-view.tsx:753)
- Pan/zoom controls not obvious
- Company info tooltip on hover only

**Proposed layout**:
```
┌────────────────────────────────────────┐
│ [Minimal header - back + title]        │
├────────────────────────────────────────┤
│                                        │
│        [Floorplan canvas]              │
│        (pinch to zoom)                 │
│                                        │
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ 🔍 Search companies...             │ │  ← Expandable search
│ └────────────────────────────────────┘ │
│ [Filter: All] [Food] [IT] [Mech] →    │  ← Scrollable chips
├────────────────────────────────────────┤
│ [Company detail bottom sheet when tap] │
└────────────────────────────────────────┘
```

**Files**: `floorplan-view.tsx`

### 2.4 Company Dashboard (`/dashboard`)

**Current problems**:
- Overview cards may stack awkwardly
- Event stats tables overflow
- Multiple CTAs compete for attention

**Proposed layout**:
```
┌────────────────────────────────────────┐
│ ☰  TechnoBel Dashboard                 │
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ Next event: Career Day             │ │  ← Highlight card
│ │ 📍 Booth B12  |  🍺 Order drinks   │ │
│ └────────────────────────────────────┘ │
├────────────────────────────────────────┤
│ Quick Actions                          │
│ [Scan QR] [CV Book] [Vacancies]        │  ← Grid of 3
├────────────────────────────────────────┤
│ Recent Activity                        │
│ • 12 new scans today                   │  ← Simple list
│ • Form response needed                 │
└────────────────────────────────────────┘
```

**Files**: `src/app/(protected)/dashboard/page.tsx`

### 2.5 Scans Page (`/dashboard/scans/*`)

**Current problems**:
- Table with many columns overflows
- Scan details require click-through

**Proposed layout**:
Replace table with **card list** on mobile:

```
┌────────────────────────────────────────┐
│ Your Scans                   [Filter ▼]│
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ Jan Peeters                        │ │
│ │ 📧 jan@kuleuven.be                 │ │
│ │ 🎓 Computer Science • 2nd Master   │ │
│ │ 📅 Career Day • 10:32              │ │
│ │                      [Contact →]   │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ ...next scan card                  │ │
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

**Files**: `src/app/(protected)/dashboard/scans/*.tsx`

### 2.6 CV Book (`/dashboard/job-platform/cv-book`)

**Current problems**:
- Table of students overflows
- Filter controls stack poorly
- Download buttons small

**Proposed layout**:
Card-based student list with expandable filters:

```
┌────────────────────────────────────────┐
│ CV Book 2026-2027            [Filter ▼]│
├────────────────────────────────────────┤
│ 127 students • 23 favorited            │
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ ⭐ Lien Peeters           [💾 CV]  │ │
│ │ Computer Science                   │ │
│ │ in LinkedIn                        │ │
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

**Files**: `src/app/(protected)/dashboard/job-platform/cv-book/*.tsx`

### 2.7 Settings (`/dashboard/settings/*`)

**Current problems**:
- Tab bar may overflow
- Form inputs need proper spacing
- Image upload preview cramped

**Proposed layout**:
Stack tabs vertically as a list, or use swipeable tabs:

```
┌────────────────────────────────────────┐
│ Settings                               │
├────────────────────────────────────────┤
│ [Company Info →]  (current)            │
│ [Team Members →]                       │
│ [Billing →]                            │
├────────────────────────────────────────┤
│        Form fields (full width)        │
│                                        │
│ ┌────────────────────────────────────┐ │
│ │ [Sticky Save button]               │ │
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

**Files**: `src/app/(protected)/dashboard/settings/*.tsx`

---

## 3. Shared Mobile Components to Build

### New Components

| Component | Purpose | Location |
|-----------|---------|----------|
| `MobileTabBar` | Bottom tab navigation for public site | `src/components/site/` |
| `MobileCardList` | Table→card conversion wrapper | `src/components/admin/` |
| `BottomSheet` | Mobile modal alternative | `src/components/ui/` |
| `StickyActionBar` | Fixed bottom CTA container | `src/components/ui/` |
| `FilterChips` | Horizontal scrolling filter pills | `src/components/ui/` |
| `MobileHeader` | Slim header with drawer toggle | `src/components/site/` |

### Component Patterns

```tsx
// MobileCardList usage
<DataTable 
  rows={scans}
  columns={columns}
  mobileRenderer={(row) => <ScanCard scan={row} />}  // ← New prop
/>

// BottomSheet usage (replaces modal on mobile)
<ResponsiveDialog>
  <DialogTrigger>Open</DialogTrigger>
  <DialogContent>  {/* Modal on desktop, sheet on mobile */}
    ...
  </DialogContent>
</ResponsiveDialog>
```

---

## 4. Technical Approach: Keeping Desktop Unchanged

### Core Strategy: `md:hidden` / `hidden md:block` patterns

```tsx
// Example: Table on desktop, cards on mobile
<div className="hidden md:block">
  <DataTable rows={data} columns={columns} />
</div>
<div className="md:hidden">
  <MobileCardList data={data} renderCard={(item) => <MyCard item={item} />} />
</div>
```

### Rules

1. **Never modify existing desktop styles** — only add `md:hidden` to hide mobile-only components
2. **New mobile components** are wrapped in `md:hidden` and load only on mobile
3. **Responsive utilities** already exist: `max-md:`, `roomy:`, `touch:` variants
4. **CSS variables** (`--card-px`, `--dialog-p`) already handle spacing

### Verification Checklist

Before merging each PR:
- [ ] Desktop screenshot at 1280×800 matches baseline exactly
- [ ] No new `@media` queries affecting ≥768px
- [ ] No changes to Tailwind config breakpoints
- [ ] Desktop-only code paths unchanged (via `hidden md:block`)

---

## 5. Implementation Order

### Phase 1: Foundation (Week 1)
**Goal**: Shared mobile components, no visible changes yet

| Task | Files | Complexity |
|------|-------|------------|
| Create `MobileTabBar` component | `src/components/site/MobileTabBar.tsx` | Medium |
| Create `BottomSheet` component | `src/components/ui/bottom-sheet.tsx` | Medium |
| Create `StickyActionBar` component | `src/components/ui/sticky-action-bar.tsx` | Low |
| Add safe-area CSS utilities | `src/app/globals.css` | Low |
| Create `MobileCardList` wrapper | `src/components/admin/MobileCardList.tsx` | Medium |

### Phase 2: Public Site Mobile (Week 2)
**Goal**: Students and visitors get new mobile nav + key page fixes

| Task | Files | Priority |
|------|-------|----------|
| Integrate `MobileTabBar` in public layout | `src/app/(public)/(site)/layout.tsx` | Critical |
| Homepage mobile layout | `home-client.tsx` | High |
| Event page mobile improvements | `page-client.tsx`, `sub-page-header.tsx` | High |
| Floorplan mobile fixes | `floorplan-view.tsx` | Medium |
| Company page mobile | `company/[companyName]/page.tsx` | Medium |

### Phase 3: Company Dashboard Mobile (Week 3)
**Goal**: Company reps can use dashboard effectively on phone

| Task | Files | Priority |
|------|-------|----------|
| Dashboard overview mobile | `dashboard/page.tsx` | Critical |
| Scans page → card list | `dashboard/scans/*.tsx` | Critical |
| CV Book mobile | `dashboard/job-platform/cv-book/*.tsx` | High |
| Settings pages mobile | `dashboard/settings/*.tsx` | Medium |
| Vacancy management mobile | `dashboard/job-platform/vacancies/*.tsx` | Medium |

### Phase 4: Protected Shell Polish (Week 4)
**Goal**: Sidebar improvements, quick actions

| Task | Files | Priority |
|------|-------|----------|
| Sidebar mobile improvements | `app-sidebar.tsx`, `nav-main.tsx` | Medium |
| Add quick action FABs | Context-dependent | Low |
| Shifter dashboard mobile | `dashboard/shifter/client.tsx` | Medium |
| Order drinks mobile | `dashboard/order-drinks/*.tsx` | Medium |

### Phase 5: Admin Panel (Backlog)
**Goal**: Admin usable on tablet/large phone (lower priority)

| Task | Complexity |
|------|------------|
| Admin tables → responsive | High (many pages) |
| Form builder mobile | High |
| Floorplan editor mobile | Very High (skip for now) |

---

## 6. Phase Split for Reviewable PRs

Each implementation phase produces one PR:

| PR | Title | Contains |
|----|-------|----------|
| #1 | `feat(mobile): foundation components` | New components, no visible changes |
| #2 | `feat(mobile): public site navigation` | MobileTabBar integration |
| #3 | `feat(mobile): public page layouts` | Homepage, event, company pages |
| #4 | `feat(mobile): company dashboard` | Dashboard, scans, CV book |
| #5 | `feat(mobile): settings and polish` | Settings, sidebar improvements |

Each PR includes:
- Desktop baseline comparison (automated or screenshot)
- Mobile before/after screenshots
- Touch target verification
- Horizontal scroll test at 360px

---

## Open Questions for Review

1. **Bottom tab bar icons**: Should we use the same icons as the current nav, or more universal symbols?
2. **Card list vs responsive table**: For scans/CV book, should we build a generic `ResponsiveTable` or page-specific card components?
3. **Admin priority**: Should admin mobile be deferred entirely, or include basic tablet usability?
4. **Floorplan gestures**: Native pinch-to-zoom vs. library (hammer.js, use-gesture)?

---

## Appendix: Mobile Design Tokens

Add to `globals.css`:

```css
/* Safe area insets for notch devices */
.pb-safe { padding-bottom: env(safe-area-inset-bottom, 0); }
.mb-safe { margin-bottom: env(safe-area-inset-bottom, 0); }

/* Mobile tab bar height (including safe area) */
--mobile-tab-height: calc(56px + env(safe-area-inset-bottom, 0));

/* Touch-friendly sizing */
--touch-target-min: 44px;

/* Mobile-specific spacing */
--mobile-gutter: 1rem;
```
