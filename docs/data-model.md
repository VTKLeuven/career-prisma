# Data model

`prisma/schema.prisma` (~880 lines, ~55 models) is authoritative. Read it before
guessing. Highlights:

## The yearly cycle

`AcademicYear` → `CareerEvent` → `CareerEventOption` (what a company can buy)
→ `CompanyCareerEventOption` (what a company bought, for a given year).
`CareerSubOption` / `CompanyCareerSubOption` add finer-grained purchases.
Nearly every business question is scoped by academic year.

### What a purchase grants

What buying something *gives* a company lives in `CareerSubOptionGrant`
(`career_sub_option_grants`): rows of a sub-option, a `type` and a JSON
`config`. The table is deliberately generic -- the meaning of each type, how
long it lasts and which configs are valid are defined in code, in
[`src/lib/grants.ts`](../src/lib/grants.ts), so a new kind of access is a new
entry there, not a migration. Today's types:

| Type | Gives | Lasts |
|---|---|---|
| `cv_book` | CV books; config `{"scope": "sale_year"}` or `{"scope": "books", "bookIds": [...]}` (how an older book is sold) | for good |
| `company_page` | the public `/company/<name>` page (the company must also be `published`) | the year sold |
| `vacancies` | posting on the vacancy platform | the year sold |
| `matching_software` | seeing matched students | the year sold |
| `student_schedules` | student schedules on the dashboard | the year sold |
| `extra_booth` | a second booth on the floorplan | the year sold |

- **Only sub-options carry grants.** A package (`CareerEventOption`) grants
  whatever the sub-options it includes grant. Packages are copied to a new row
  every academic year; sub-options are not, so their grants simply stay.
- **Names are labels.** Access used to be decided by sub-option names ("CV
  Book", "Company Page On Platform", anything with "matching" and
  "software"...), so renaming one switched a feature off. The migration that
  added the table backfilled grants from those names; nothing reads names now.
- **How it is checked.** `shapeCompany()` puts the grant types a company holds
  *this* academic year on `company.grants`, and the synchronous checks in
  `src/lib/utils/company-access.ts` (`hasGrant()`, `hasCompanyPageAccess()`)
  read that, in server and client code alike. `cv_book` lasts for good, so it
  is worked out across every year's sales in `listCVBookAccessForCompany()`.
- An admin sets grants in `/admin/career-options` -> Sub-options ("Purchasing
  this grants access to"). A type in the database that the running code does
  not know is ignored.

## The event itself

`CareerEventPage` — public page content, including `latitude`/`longitude`
(formerly a PostGIS point). It has **no status column of its own**: the page is
public exactly when `CareerEvent.status` is `"published"`. Both rows used to
carry a draft flag and only the page's one gated anything, so the two could
disagree; the event's flag is now the single gate, and the admin page form
writes it through to the event. Its `header_buttons` JSON array picks the
header buttons, plus one entry that is not a header button: `"companies"`
makes the list of attending companies public (the hero's "Explore companies",
`/api/events/companies` and the page payload all check it). It is off by
default and not carried into a new edition, so the list stays hidden until VTK
announces it. `Floorplan` → `Booth` → `Zone`/`ZoneBooth`.
`Speaker`, `Timetable`, `Schedule`, `Drink`/`Order`/`OrderingSettings`,
`EventCheckin` and `AttendantScan` (QR badge scanning at booths).

A registration's scan link is `form_responses.attendant_uuid`
(`/attendant/<uuid>`; without hyphens it is the check-in barcode). A new
event-registration response gets one when it is created. Admins make a form
an event registration by editing the active version in place, so a response
sent before that has none. It is filled in, never replaced, by
`ensureAttendantUuid()` / `initializeAttendantUuids()` in
`src/lib/repos/forms.ts`. That happens when the student registers again (who
then also gets the ticket mail), when the admin responses page loads, and
before a QR mailing. No admin action and no cron job is needed.

## People

- `User` + `Role` — company representatives and VTK staff. Four roles exist, and
  their names are misleading, so code matches on the **id**, never the name:

  | Role | Id prefix | Who |
  |---|---|---|
  | `Company Rep` | `d5475bf4` | company representatives (the bulk of the table) |
  | `VTK Career` | `7b128ef4` | **sales.** Assignable as a company contact person and listed in the public homepage team section |
  | `Administrator` | `c4e63615` | **internal / support.** Same permissions as VTK Career, never advertised |
  | `Student` | `daf734af` | unused; cannot sign in |

  Only the first three may sign in — see [auth.md](auth.md). The ids are also
  exported from [`src/lib/roles.ts`](../src/lib/roles.ts) for UI that needs
  them; the two authorization copies named in auth.md stay separate on purpose.

  `users.profile_link` is the URL a visitor is sent to when they click a
  person's card in the homepage team section. It only applies to the two
  internal roles, so `/admin/users` shows the field for those roles only and
  clears it when the role changes. It reaches `window.open()` unescaped, so
  `src/lib/repos/users.ts` drops anything that is not http(s) on write.
- `Student` — separate table, separate login, separate password column.
  Both password columns are argon2id.
- `CompanyUserRequest` — company reps awaiting admin approval.

### Company mail: the primary contact

`companies.primary_contact_id` names the one representative VTK's automated
mail for that company goes to (BR-66). **Null means "mail every active
or invited representative"** — what happened before the column existed, and still the
default. An admin sets it on the Admin tab of a company's edit panel in
`/admin/companies`; a company's own users set it on
`/dashboard/settings/users`, for their own company only (the action takes the
company from the session). Both go through `setPrimaryContact()` in
`src/lib/repos/company.ts`, the only write path — `toCompanyWrite()` drops the
field — which refuses a user of another company, or one who is not active or
invited or has no address, instead of quietly clearing it.

Readers ask `companyPrimaryContactRecipients()` (or, for a list already
loaded, `primaryContactOf()`): the primary contact when it is set and still an
active or invited rep of the company with an address, else every such rep. A
primary contact archived or moved to another company since is therefore
ignored rather than mailed; the column is only cleared by an edit or when the
user row is deleted (`ON DELETE SET NULL`). Today two mails follow it:

- **Form reminders** — `/api/admin/forms/<id>/reminder-recipients` offers only
  the primary contact for a company that has one; for the others it lists
  every representative as before (that list has never filtered on status).
  The automatic reminders (BR-65, see "Automatic form reminders" below) use
  `companyPrimaryContactRecipients()`, so without a primary contact they go
  to active and invited representatives only.
- **Vacancy access mail** — see the vacancy platform below.

The rest is left alone because it is addressed to one person by its nature:
invites and password resets go to that account, form confirmations to the
address typed into the form, vacancy inquiries to the vacancy's
`contact_email`, and CV-book and company-page requests go to the company's
VTK salesperson, not to the company.

## Company-facing products

- `CvBook` / `CvBookScreening` / `CvBookFavourite` — students upload CVs,
  admins screen them, companies request access and favourite candidates.
  A `CvBook` is not a document: it points at a form plus the field names
  holding name, email, study, CV and LinkedIn, and its contents are read live
  from that form's responses (`getCVBookStudentData()`). The rules that are
  easy to miss, all in `src/lib/repos/cv-book.ts`:
  - **One form, many years.** `/forms/cv-book` feeds every year's book. A
    response belongs to the book whose academic year had most recently started
    when it was submitted (the oldest book also keeps anything earlier), and a
    signed-in student's resubmit starts a new response once a new academic
    year has begun (`cvBookResponseWindowStart()`), instead of overwriting last
    year's CV.
  - **Mapped by field name, across every version.** A response with nothing
    in the mapped CV, study or name field (or its backup) is skipped, and a
    CV the mapping misses is never marked private either. A copied form keeps
    all its source's versions, whose fields carry nearly the same labels, so
    the mapping editor on `/admin/cv-book` lists the current version's fields
    first, marks fields only older versions have (kept: older books and
    backups map to them on purpose) and warns -- never blocks -- when the CV,
    study or email field misses the current version
    (`src/lib/cv-book-mapping.ts`). Screening says how many responses it
    could not show and which field was empty (counts and names only, never
    values), with a link to the book's mapping (`?edit=<id>`).
  - **Access per year bought, for good.** A company opens a book its
    `cv_book` grants cover -- the year of the sale, or specific books -- for
    good (`listCVBookAccessForCompany()`, see "What a purchase grants"), and
    only while the book is published.
  - **One publish switch, no bulk approval.** `cv_books.active` alone decides
    whether companies see a book ("Publish" / "Unpublish" in admin), and it
    can be flipped both ways. Companies only ever see CVs an admin approved
    one by one: publishing approves nothing, so CVs sent later stay hidden
    until screened. `screening_complete` (the old "Mark ready for companies",
    which bulk-approved every unscreened CV) is no longer read; its column is
    left for a later migration to drop.
  - **CVs are private files.** `files.private` is set on every CV in a book
    (`markCVFilesPrivate()`, after each submission and book change);
    `/api/files` then serves it only to an admin, a company that can see that
    CV, or the student who uploaded it (`src/lib/file-access.ts`), uncached.
  - **Students can opt out.** `students.cv_book_opt_out`, switched on
    `/student/account`, hides them from companies in every book; matched by
    student id, or by email for CVs sent without signing in. Screening still
    lists them as "Withdrawn by student".
  - A `master-degrees` study field stores ids; the book shows master and
    faculty names, and screening offers the masters as study options.
  - **Older books are imported, not collected.** `/admin/cv-book` ->
    "Import old CV book" reads a Litus export (one PDF per year,
    `src/lib/litus-cv-book.ts`), cuts one private PDF per CV and creates the
    book from the usual parts (`createImportedCVBook()`): its own closed form
    (version metadata `imported_cv_book`, which the submit action refuses), one
    response per CV, every CV approved, the book hidden. Study is the programme
    name as Litus printed it. Some imported CVs have no email, so the book no
    longer drops a CV for lacking one. A year holds one book, so a year that
    has one cannot take an import.
- `Vacancy` + `VacancyType` / `VacancySector` / `VacancySectorLink` /
  `VacancyMaster` / `VacancySectionConfig` — job board. A company posts and
  publishes from its dashboard only with the `vacancies` grant (admins always
  may); that side and `/admin/vacancies` are live on production. The public
  listing, a vacancy's page and its contact form are still behind
  `DEV_ENVIRONMENT` ([design-decisions.md](design-decisions.md) #7).
  - **Contact fields are internal.** `contact_email` is where the contact form
    on the public vacancy page is delivered, server-side
    (`lib/vacancy-contact-inquiry.ts`); `contact_name` / `contact_phone` are
    kept for reference. None of the three is shown publicly or sent to the
    public pages: `toPublicVacancy()` in `app/actions/vacancies.ts` strips them
    (and sanitizes the HTML sections) for the `PublicVacancy` type.
  - **Company and admin writes are whitelisted** to the form's fields
    (`EDITABLE_VACANCY_FIELDS`), because the repo turns any key into a column
    write.
  - **Access mail.** When an admin records a sale carrying the `vacancies`
    grant — a new sale, or a cancelled one sold again — the company's primary
    contact, or with none every active or invited representative (see
    "Company mail" under People), gets one mail
    (`lib/vacancy-access-notification.ts`, sent after the response through
    `sendEmail()`, so the dev site and SMTP-less local builds only log it).
    `companies.vacancy_access_notified_at` limits it to one per company per
    academic year: it only sends when that is empty or older than the start of
    the sale's year, claimed with one conditional `UPDATE`. A sale for a year
    that is not running now (a backfill, or next year's — which grants access
    only when the year starts, from the clock), and attaching the grant to a
    sub-option already sold, send nothing.
- `MatchingSoftware`, `StudentMatchingResponse*`, `CompanyMatchingResponse*` —
  student↔company matching questionnaire.
- `Form` / `FormVersion` / `FormResponse` — the generic form builder used for
  company intake, with a versioned schema. A form has two names: `name` is
  the internal one admins see in the back office (often long and
  descriptive), `display_name` is what companies see — the dashboard card,
  the company form page, the company confirmation email and form reminders.
  `display_name` is optional (blank is stored as NULL) and falls back to
  `name` through `formDisplayName()` in `src/lib/form-fields.ts`; use that
  helper on any new company-facing surface. It only exists for **company
  forms**: there is no form-type column, the type is
  `metadata.is_company_form` on each `FormVersion` (read with
  `isCompanyFormMetadata()`), so `formDisplayName()` takes the version's
  metadata and returns `name` for any other type, and the admin dialogs only
  show the Display Name field while the type is "Company form". Student-facing
  form pages still show `name`. A field's title (`label`) is
  optional: untitled inputs continue the titled field above them
  ("Representative names" → one input per name), and headers fall back to the
  placeholder (`fieldDisplayLabel()` in `src/lib/form-fields.ts`). For
  signed-in students, `master-degrees` and `study-year` fields start filled in
  from their account (`studyPrefillForFields()`, computed in
  `fetchPublicFormBySlugAction`). `study-year` stores the **English label**,
  not the SSO enum value, so answers read like any other select in the
  responses table, the CSV export and the CV book. `study-programme` is a
  retired field type: the builder no longer offers it, but it still renders
  for forms that already had it. An `information` field (BR-70) asks
  nothing: it is text for the people filling in the form, with links. Its
  content is Markdown typed in the builder, kept in the field's existing
  `description` (its `label` is an optional heading), so it needs no column
  of its own. `FormInformationText` renders it with `react-markdown`
  (GFM, and a single Enter is a line break): raw HTML is never rendered,
  images are dropped, unsafe URLs such as `javascript:` are emptied, a link
  target without a scheme gets `https://` (or `mailto:` for an e-mail
  address), bare web and e-mail addresses become links, and links open in a
  new tab. It is never required and stores no
  answer, and `answerFields()` / `isInformationField()` in
  `src/lib/form-fields.ts` keep it out of the responses table, the CSV export,
  the response editor and the CV book, floorplan and scanning-column pickers;
  use them wherever a new screen lists a form's answers. The `linkedin` field is the only link-typed
  field. Its answer is stored with a scheme: `normalizeUrlAnswer()` adds
  `https://` when one is missing (`linkedin.com/in/x`) and refuses anything
  that is not an http(s) link, on the form pages and again in
  `submitFormResponseAction` (BR-71). The LinkedIn-profile shape is checked
  on the form pages only, as before. **Duplicate** in the admin forms list
  (`duplicateForm()`) copies the form row and every version, never the
  responses; the copy is disabled, named "<name> (copy)" / "(copy 2)" … with
  slug `<slug>-copy` / `-copy-2` …. The version active on the source stays
  active on the copy: the questions (`form_versions.schema.fields`) and the
  type settings (`metadata`) the admin builder and edit dialog show are the
  active version's, so a copy without one looked empty (BR-62). When the
  source has no active version at all (a copy made before BR-62, or any form
  whose versions are all inactive), the copy activates its newest version, so
  a copy has questions whenever its source has any version. Disabling the form
  is what keeps the copy off `/forms/<slug>` and the company forms. The copy
  keeps the source's event metadata (`is_event_registration`,
  `metadata.event_id`), so change the event before enabling a copy: enabling
  it makes the copy that event's registration form and lists it next to the
  source on company dashboards.
  `forms.folder` is a free-text label that groups the admin forms list
  (`/admin/forms`) into sections; null is "No folder". It is deliberately not
  a `Folder` table or a tree -- staff asked for a tidier overview (BR-55), and
  nesting would have needed a model, ordering and drag-and-drop for little
  gain. Folders exist only while a form uses them; the dialogs list the ones
  in use as one-click choices (and point out a name that differs from one only
  in case), so a typo does not start a second folder. Nothing outside the
  admin list reads it.

### Automatic form reminders

A company form can mail the companies that have not filled it in yet, every
N weeks (BR-65). Two pieces of schema:

- **`forms.reminder_settings`** (JSONB, null = off):
  `{ enabled, interval_weeks, subject, content }`, edited in the "Automatic
  reminders" section of the Edit Form dialog (company forms only) and checked
  by `validateReminderSettings()` in `updateFormAction`. Readers go through
  `parseReminderSettings()` (`src/lib/form-reminders.ts`), which reads null or
  anything malformed — an interval below 1, a non-object — as "off" instead of
  throwing. **It lives on the form, not in `form_versions.metadata`**, unlike
  every other form setting: metadata belongs to the active version, so a
  schedule stored there would silently stop or reset whenever an admin
  published a new version, and two versions could disagree about it. Switching
  reminders off keeps the template; a duplicated form keeps it too, switched
  off.
- **`form_reminder_sends`** — one row per (form, company), `UNIQUE (form_id,
  company_id)`, holding when that company was last sent an automatic reminder
  for that form. The cron moves `sent_at` forward rather than adding rows,
  and deleting the form or the company deletes its rows (`ON DELETE
  CASCADE`). Manual reminders from the responses page are not recorded.

Who is reminded is decided by `listCompaniesMissingFormResponse()` in
`src/lib/repos/forms.ts`, the one query behind the responses page's
"Incomplete" company list, its manual reminder dialog and the cron, judged on a
version (the active one for the cron); the "Incomplete" count on that page is
still computed separately, client-side, by `loadCompanyStats()` in
`responses-client.tsx`, and can differ from the list:

- **Must fill it in:** the companies of the version's `event_id` (as on the
  event's company list) that hold one of its `option_ids`, when it names any.
- **Has filled it in:** the rule the company dashboard shows "done" by — a
  response to that version or a newer one when the version is mandatory
  (`is_compulsory`), a response to *any* version of the form otherwise.
  Archived responses do not count here, but the dashboard
  (`checkCompanyFormCompletionBatchWithCompulsory()` and the batch checks
  under it) does not filter them out. The two agree except for a company
  whose only qualifying response is archived: its dashboard says done, yet it
  is listed as incomplete and reminded.

`GET /api/cron/form-reminders` (see [architecture.md](architecture.md#background-work))
then sends to each such company that is due (`selectDueCompanies()`, with
twelve hours of slack so a daily run a few minutes early does not slip a day):
one never reminded once both the form and the company are `interval_weeks`
old -- the form from its **active version's creation**, the company from its
`assigned_at`, the creation date of the sale that put it on the list (its
first sold sale linked to the event or, when the version names options, of
one of them, whichever is later; sales keep no "sold at") -- and one reminded
before once its `sent_at` is `interval_weeks` old. A company added three
weeks after the form opened is thus first reminded `interval_weeks` after it
was added, and activating a new version restarts the wait for companies not
yet reminded. Manual reminders do not wait. One mail per recipient
from `companyPrimaryContactRecipients()`, each with the company's assigned
salesperson (`companies.salesperson_id`, when their account is active or
invited) in cc and as Reply-To (`companySalespersonEmails()`), so a reply
reaches them instead of the sender mailbox; without one the mail has no
Reply-To. The manual reminders cc them and set Reply-To the same way. A company reminded through several representatives therefore
gives its salesperson one copy per representative. Enabling reminders on a
form that has been open a while therefore mails every company still missing
whose sale is old enough on the next daily run. The template's tags are
`{company}`, `{name}`, `{form_name}` (the display name), `{weeks_open}` —
whole weeks since the **active version was created**, as there is no
publication date — and `{form_link}`, the "Complete Form" button (the plain
URL in a subject). The manual and automatic reminders share the rendering
(`buildReminderEmail()`).

## Study programmes

`Faculty` → `FacultyMaster` → `Master`, joined to companies via `CompanyMaster`
and to vacancies via `VacancyMaster`.

`masters.study_programme` links a master to a vtk.be study programme (the SSO
enum value from `src/lib/study-options.ts`), set in `/admin/masters`. It is
what lets one question type serve everyone: a student with a vtk.be programme
gets the linked master prefilled in `master-degrees` fields, and anyone whose
programme is theirs to choose ticks masters (or a faculty without masters) on
`/student/account`, stored as `students.study_master_ids` /
`study_faculty_ids` and prefilled the same way (`src/lib/study-choices.ts`,
see [auth.md](auth.md#study-info-who-may-change-what)). These are plain id
lists rather than junctions: a deleted master or faculty just stops matching.
Several masters may share a programme; a single-choice field is then left
empty rather than guessed.

A `master-degrees` form question offers exactly the masters and faculties of
`/admin/masters` and `/admin/faculties` (Education > Master categories) —
nothing of its own (BR-69). There is no way to add a master to one form only,
so the field's `options` strings, left over when a checkbox field was converted
to `master-degrees`, are never offered; appending them is what listed
"Nanoscience" twice. The options are loaded on the server with the form
(`loadMasterDegreeChoices()` in `src/lib/masters-data.ts`, trimmed to
`MasterDegreeChoices`) and passed to `FormFieldRenderer` as `masterDegrees`:
`/forms/<slug>` gets them in `fetchPublicFormBySlugAction()`'s payload, the
company form from its server `page.tsx`, the responses edit dialog from the
masters its page already loads. The field does not fetch them itself.

Answers store ids (`<master>`, `fac:<faculty>:<master>`, `fac:<faculty>`), so a
master or faculty deleted or moved after an answer was saved leaves an answer
no option matches. The field still shows it — ticked, or as the select's
value — labelled with whatever still resolves plus "(no longer available)", and
keeps it until the user unticks or replaces it; neither the form nor the
server rejects it. Labels saved before answers held ids are matched to an
option by name where one exists and otherwise shown the same way.

Master `name` / `short_name` and faculty `name` are trimmed on every write
(`toMasterWrite()` / `toFacultyWrite()` in `src/lib/repos/features.ts`), not
when exported: the CSV exports print them as stored, and a leading space broke
the staff's InDesign import (BR-64). The admin forms also trim them before
submit (`trim: true` on those `ResourceManager` fields). Migration
`20261124160507_trim_master_faculty_names` cleaned the rows saved before that,
stripping the same characters as JavaScript's `String.prototype.trim()` —
ASCII whitespace plus Unicode spaces such as the no-break space (U+00A0) and
the BOM (U+FEFF) — so a stored value is clean whichever way it got there.

`masters.description` is rich-text HTML explaining what a study direction is
about, for companies (BR-67). It is separate from `masters.modules`, the
curriculum list `/our-students` prints inline. Staff fill it in per master in
`/admin/masters`; when set, `StudyDirectionInfoButton`
(`src/components/StudyDirectionInfoButton.tsx`) shows an info button that opens
it in a dialog — next to each `master-degrees` form-field option (a master, or
a faculty's master row, "Other" included; `FormFieldRenderer`, e.g. the company
guide form; in single-choice mode only for the selected master) and beside each
heading on `/our-students`. Faculty-only `fac:<id>` rows and saved answers the
field no longer offers carry no description and so no button. Masters without
one show no button. The sanitising policy (allowed tags, `href` only,
links forced to a new tab) lives once in `src/lib/study-direction-description.ts`,
a module with no `server-only` and no DOMPurify import so both sides share it.
`/our-students` sanitises on the server and passes `htmlIsSanitised`; the form
renderer is a client component and cannot, so the button sanitises in the
browser — loading `isomorphic-dompurify` with a dynamic `import()` when the
dialog opens. A static import would put DOMPurify back into `/our-students`'
client bundle, which that page was deliberately rid of.

## Files

`File` rows carry metadata; bytes live on disk under `UPLOADS_DIR`, named by the
row's UUID. Served through `src/app/api/files/[fileId]`.

## System logs

`SystemLog` (`system_logs`) is the technical log the IT admins read at
`/admin/system-logs` — see [architecture.md](architecture.md#system-logs). It
has no relations on purpose: `student_id` is a plain integer so a log line
outlives the student it mentions and never blocks deleting one.

## Conventions

- Table names are `@@map`ped to snake_case plurals; Prisma model names are
  PascalCase singular.
- Foreign keys are suffixed `_id`.
- `date_created` / `date_updated` exist on most tables (Directus inheritance).
- Migrations live in `prisma/migrations/`. `00000000000000_init` is the
  baseline captured from the Directus database — never edit it.
