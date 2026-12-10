// lib/repos/forms.ts
import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Form, FormVersion, FormResponse, FormSchema, FormMetadata, FormField } from "@/lib/schema";
import { shapeDate, shapeTime } from "@/lib/repos/_shape";
import { attendingCompaniesWhere } from "@/lib/repos/company";
import { parseReminderSettings } from "@/lib/form-reminders";

/**
 * Ids cross this API as strings; forms, versions and responses use integer keys.
 * Returns null for anything non-numeric so callers can bail rather than query
 * with NaN.
 */
const num = (v: string | number): number | null => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const nums = (vs: Array<string | number>): number[] =>
  vs.map(num).filter((n): n is number => n != null);

/** Directus returned `form_versions` nested under the form; consumers still read that. */
const FORM_INCLUDE = { formVersions: { orderBy: { version_number: "desc" as const } } } as const;

function shapeForm(row: Record<string, any> | null): Form | null {
  if (!row) return null;
  const { formVersions, ...rest } = row;
  return { ...rest, form_versions: formVersions ?? [] } as Form;
}

/**
 * Archived responses are excluded everywhere the student/company dedupe
 * matters. `archived` is nullable, so NULL counts as not archived.
 *
 * NOTE: this is an `OR`, so it must never be spread into the same object
 * literal as another `OR` -- the second key wins and this filter vanishes
 * without any error. Combine them with `AND: [NOT_ARCHIVED, other]` instead.
 */
const NOT_ARCHIVED = { OR: [{ archived: null }, { archived: false }] };

/**
 * `data._student_id` is stored as a JSON *number*, not a string.
 *
 * The Directus code compared it with `===` against a string-typed studentId,
 * which is false for 553 === "553"; it only worked because callers happened to
 * pass a number despite the annotation. Matching on both representations makes
 * it correct regardless of what the caller passes.
 *
 * This is also why the JSON columns were migrated to jsonb: Prisma's JSON
 * filters compile to jsonb operators and silently match nothing against a
 * `json` column.
 */
function studentIdMatch(studentId: string | number) {
  const asString = String(studentId);
  const asNumber = Number(studentId);
  const alternatives: Prisma.FormResponseWhereInput[] = [
    { data: { path: ["_student_id"], equals: asString } },
    { data: { path: ["student_id"], equals: asString } },
  ];
  if (Number.isFinite(asNumber)) {
    alternatives.push(
      { data: { path: ["_student_id"], equals: asNumber } },
      { data: { path: ["student_id"], equals: asNumber } }
    );
  }
  return { OR: alternatives };
}

// ===================== FORMS =====================

/**
 * Forms, newest first. Without `limit` this returns every form: the admin
 * forms list pages them in the browser, and the form pickers (CV books,
 * matching software, events) have to offer old forms too. It used to default
 * to 25, which silently hid every older form from all of them.
 */
export async function listForms(opts?: {
  search?: string;
  limit?: number;
  page?: number;
  sort?: string;
}) {
  try {
    const { search, limit, page = 1, sort = "-created_at" } = opts ?? {};
    const desc = sort.startsWith("-");
    const sortField = desc ? sort.slice(1) : sort;

    const rows = await prisma.form.findMany({
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { display_name: { contains: search, mode: "insensitive" } },
              { slug: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
              { folder: { contains: search, mode: "insensitive" } },
            ],
          }
        : undefined,
      include: FORM_INCLUDE,
      orderBy: { [sortField]: desc ? "desc" : "asc" },
      take: limit,
      skip: limit ? (page - 1) * limit : undefined,
    });

    return rows.map((r) => shapeForm(r)!) as Form[];
  } catch (error) {
    console.error("[listForms] Error listing forms:", error);
    throw error;
  }
}

export async function getFormById(id: string) {
  try {
    const formId = num(id);
    if (formId == null) return null as unknown as Form;
    const row = await prisma.form.findUnique({ where: { id: formId }, include: FORM_INCLUDE });
    return shapeForm(row) as Form;
  } catch (error) {
    console.error("Error getting form by id:", error);
    throw error;
  }
}

/**
 * Directus needed a separate public-client variant of the slug lookup because
 * the authenticated client would 403 for anonymous visitors. There is no
 * permission layer now, so this is the same query; the export is kept so
 * callers do not have to change.
 */
export async function getPublicFormBySlug(slug: string) {
  try {
    const row = await prisma.form.findUnique({ where: { slug }, include: FORM_INCLUDE });
    return shapeForm(row);
  } catch (error) {
    console.error("[getPublicFormBySlug] Error getting public form by slug:", error);
    throw error;
  }
}

/**
 * `display_name` is optional: a blank one is stored as NULL, so "no display
 * name" has one representation and formDisplayName() falls back to `name`.
 * Left untouched when the caller did not send it.
 */
function normalizeDisplayName<T extends Record<string, unknown>>(data: T): T {
  if (!("display_name" in data)) return data;
  const value = typeof data.display_name === "string" ? data.display_name.trim() : "";
  return { ...data, display_name: value || null };
}

export async function createForm(data: Partial<Form> & { metadata?: unknown }) {
  try {
    // metadata belongs on the version, not the form
    const { metadata, id: _id, form_versions: _versions, ...formData } = data as Record<string, any>;
    const row = await prisma.form.create({
      data: { ...normalizeDisplayName(formData), created_at: new Date(), updated_at: new Date() } as Prisma.FormCreateInput,
      include: FORM_INCLUDE,
    });
    return shapeForm(row) as Form;
  } catch (error) {
    console.error("Error creating form:", error);
    throw error;
  }
}

export async function updateForm(id: string, data: Partial<Form>) {
  try {
    const formId = num(id);
    if (formId == null) throw new Error("Invalid form id");
    const { id: _id, form_versions: _versions, ...rest } = data as Record<string, any>;

    const row = await prisma.form.update({
      where: { id: formId },
      data: { ...normalizeDisplayName(rest), updated_at: new Date() },
      include: FORM_INCLUDE,
    });
    return shapeForm(row) as Form;
  } catch (error) {
    console.error("Error updating form:", error);
    throw error;
  }
}

/**
 * Delete a form with its versions and responses.
 *
 * The Directus version deleted every response one HTTP request at a time; a
 * form with a few thousand responses meant a few thousand round trips. This is
 * three statements in a transaction, so it is also atomic -- previously a
 * failure part-way left the form half-deleted.
 */
export async function deleteForm(id: string) {
  try {
    const formId = num(id);
    if (formId == null) return true;

    await prisma.$transaction(async (tx) => {
      const versions = await tx.formVersion.findMany({
        where: { form_id: formId },
        select: { id: true },
      });
      const versionIds = versions.map((v) => v.id);

      if (versionIds.length > 0) {
        // Responses are referenced by scans, favourites and screenings, none of
        // which cascade.
        const responses = await tx.formResponse.findMany({
          where: { form_version_id: { in: versionIds } },
          select: { id: true },
        });
        const responseIds = responses.map((r) => r.id);
        if (responseIds.length > 0) {
          await tx.attendantScan.deleteMany({ where: { form_response_id: { in: responseIds } } });
          await tx.cvBookFavourite.deleteMany({ where: { form_response: { in: responseIds } } });
          await tx.cvBookScreening.deleteMany({ where: { form_response: { in: responseIds } } });
          await tx.formResponse.deleteMany({ where: { id: { in: responseIds } } });
        }
        await tx.formVersion.deleteMany({ where: { id: { in: versionIds } } });
      }

      await tx.form.delete({ where: { id: formId } });
    });

    return true;
  } catch (error) {
    console.error("Error deleting form:", error);
    throw error;
  }
}

/** `forms.name` and `forms.slug` are VARCHAR(255); a suffix must not push them over. */
const FORM_TEXT_MAX = 255;

const withSuffix = (base: string, suffix: string) =>
  base.slice(0, FORM_TEXT_MAX - suffix.length) + suffix;

/**
 * The first candidate(1), candidate(2), … that `taken` does not report as
 * existing. Candidates are checked in batches with exact matches rather than a
 * LIKE prefix, so names containing `%` or `_`, and truncated long names, are
 * handled the same as any other.
 */
async function firstFreeValue(
  candidate: (n: number) => string,
  taken: (values: string[]) => Promise<string[]>
): Promise<string> {
  const BATCH = 50;
  for (let start = 1; ; start += BATCH) {
    const batch = Array.from({ length: BATCH }, (_, i) => candidate(start + i));
    const existing = new Set(await taken(batch));
    const free = batch.find((value) => !existing.has(value));
    if (free !== undefined) return free;
  }
}

/**
 * Copy a form and all of its versions, so staff can start this year's form
 * from last year's instead of rebuilding it (BR-37).
 *
 * The form row is copied by spreading the source, so a column added later is
 * carried over without touching this function; only the identity columns
 * (id, timestamps, name, slug) are replaced. The copy is named
 * "<name> (copy)", then "(copy 2)", "(copy 3)", …, and its slug is
 * "<slug>-copy", "-copy-2", … -- whichever is still free. A form without a
 * slug gets a copy without one.
 *
 * Two copies made at the same moment can both pick the same free slug; the
 * UNIQUE constraint rejects the second, which is then retried.
 */
export async function duplicateForm(id: string | number) {
  const formId = num(id);
  if (formId == null) throw new Error("Invalid form id");

  for (let attempt = 1; ; attempt++) {
    try {
      const row = await prisma.$transaction(async (tx) => {
        const source = await tx.form.findUnique({ where: { id: formId } });
        if (!source) throw new Error("Form not found");

        const { id: _id, created_at: _created, updated_at: _updated, name, slug, reminder_settings, ...rest } = source;
        // The copy keeps the reminder template but starts with reminders off
        // (BR-65): its versions still point at the source's event, so once
        // enabled it would otherwise mail those companies a second reminder
        // for what is meant to be a draft.
        const copyReminderSettings =
          reminder_settings == null
            ? Prisma.DbNull
            : ({ ...parseReminderSettings(reminder_settings), enabled: false } as Prisma.InputJsonValue);

        const copyName = await firstFreeValue(
          (n) => withSuffix(name, n === 1 ? " (copy)" : ` (copy ${n})`),
          async (names) =>
            (await tx.form.findMany({ where: { name: { in: names } }, select: { name: true } })).map((f) => f.name)
        );
        const copySlug =
          slug == null
            ? null
            : await firstFreeValue(
                (n) => withSuffix(slug, n === 1 ? "-copy" : `-copy-${n}`),
                async (slugs) =>
                  (await tx.form.findMany({ where: { slug: { in: slugs } }, select: { slug: true } }))
                    .map((f) => f.slug)
                    .filter((s): s is string => s != null)
              );

        const versions = await tx.formVersion.findMany({
          where: { form_id: formId },
          select: { version_number: true, schema: true, metadata: true, is_active: true },
          orderBy: { version_number: "asc" },
        });

        const now = new Date();
        // A duplicate is a draft: the form is disabled, so neither /forms/<slug>
        // nor the company forms (both need an active form) can show it until
        // staff have reviewed it and enabled it themselves. Its versions are
        // fresh rows, so no response -- which hangs off a version -- comes
        // along: responses belong to the source's edition only.
        //
        // The version that is active on the source stays active on the copy
        // (BR-62). A form's questions and its type settings are whatever its
        // active version holds -- the builder, the edit dialog and a new
        // version's inherited metadata all read only that one -- so a copy
        // with no active version looked empty: no questions in the builder,
        // and settings edits that were silently dropped.
        //
        // Copies made before that fix have no active version at all, and
        // mirroring that would just duplicate the emptiness -- an admin
        // repairing a broken copy by duplicating it got a second broken one.
        // So when the source has no active version, the copy activates its
        // newest (highest version_number, i.e. last in `versions`): the most
        // recently saved questions. A source that does have an active version
        // keeps exactly that one, even if it is not the newest.
        const sourceHasActive = versions.some((v) => v.is_active);
        const created = await tx.form.create({
          data: {
            ...rest,
            name: copyName,
            slug: copySlug,
            reminder_settings: copyReminderSettings,
            is_active: false,
            created_at: now,
            updated_at: now,
          },
        });

        if (versions.length > 0) {
          await tx.formVersion.createMany({
            data: versions.map((v, i) => ({
              form_id: created.id,
              version_number: v.version_number,
              schema: v.schema as Prisma.InputJsonValue,
              metadata: v.metadata == null ? Prisma.DbNull : (v.metadata as Prisma.InputJsonValue),
              is_active: sourceHasActive ? v.is_active : i === versions.length - 1,
              created_at: now,
            })),
          });
        }

        return tx.form.findUnique({ where: { id: created.id }, include: FORM_INCLUDE });
      });

      return shapeForm(row) as Form;
    } catch (error) {
      const slugTaken =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      if (slugTaken && attempt < 3) continue;
      console.error("[duplicateForm] Error duplicating form:", error);
      throw error;
    }
  }
}

// ===================== FORM VERSIONS =====================

export async function listFormVersions(formId: string) {
  try {
    const id = num(formId);
    if (id == null) return [] as unknown as FormVersion[];
    return (await prisma.formVersion.findMany({
      where: { form_id: id },
      orderBy: { version_number: "desc" },
    })) as unknown as FormVersion[];
  } catch (error) {
    console.error("Error listing form versions:", error);
    throw error;
  }
}

/** Same query as listFormVersions; kept because callers import it by name. */
export async function listFormVersionsForServer(formId: string): Promise<FormVersion[]> {
  try {
    const id = num(formId);
    if (id == null) return [];
    return (await prisma.formVersion.findMany({
      where: { form_id: id },
      orderBy: { version_number: "desc" },
    })) as unknown as FormVersion[];
  } catch (error) {
    console.error("[listFormVersionsForServer] Error:", error);
    return [];
  }
}

export async function getFormVersionById(id: string) {
  try {
    const versionId = num(id);
    if (versionId == null) return null as unknown as FormVersion;
    const row = await prisma.formVersion.findUnique({
      where: { id: versionId },
      include: { form: true },
    });
    if (!row) return null as unknown as FormVersion;
    const { form, ...rest } = row;
    return { ...rest, form_id: form ?? rest.form_id } as unknown as FormVersion;
  } catch (error) {
    console.error("Error getting form version:", error);
    throw error;
  }
}

export async function createFormVersion(data: {
  form_id: string;
  schema: FormSchema;
  version_number: number;
  is_active?: boolean;
  metadata?: FormMetadata;
}) {
  try {
    const formId = num(data.form_id);
    if (formId == null) throw new Error("Invalid form id");

    const row = await prisma.$transaction(async (tx) => {
      // Only one version may be active at a time.
      if (data.is_active) {
        await tx.formVersion.updateMany({
          where: { form_id: formId, is_active: true },
          data: { is_active: false },
        });
      }
      return tx.formVersion.create({
        data: {
          form_id: formId,
          schema: data.schema as unknown as Prisma.InputJsonValue,
          version_number: data.version_number,
          is_active: data.is_active ?? false,
          metadata: (data.metadata as unknown as Prisma.InputJsonValue) ?? Prisma.DbNull,
          created_at: new Date(),
        },
      });
    });

    return row as unknown as FormVersion;
  } catch (error) {
    console.error("Error creating form version:", error);
    throw error;
  }
}

export async function updateFormVersion(id: string, data: Partial<FormVersion>) {
  try {
    const versionId = num(id);
    if (versionId == null) throw new Error("Invalid form version id");

    const { id: _id, form_id, schema, metadata, ...rest } = data as Record<string, any>;

    const row = await prisma.$transaction(async (tx) => {
      if (data.is_active) {
        const current = await tx.formVersion.findUnique({
          where: { id: versionId },
          select: { form_id: true },
        });
        if (current?.form_id != null) {
          await tx.formVersion.updateMany({
            where: { form_id: current.form_id, is_active: true, id: { not: versionId } },
            data: { is_active: false },
          });
        }
      }

      return tx.formVersion.update({
        where: { id: versionId },
        data: {
          ...rest,
          ...(form_id !== undefined
            ? { form_id: num(typeof form_id === "object" ? form_id.id : form_id) }
            : {}),
          ...(schema !== undefined ? { schema: schema as Prisma.InputJsonValue } : {}),
          ...(metadata !== undefined
            ? { metadata: (metadata as Prisma.InputJsonValue) ?? Prisma.DbNull }
            : {}),
        },
      });
    });

    return row as unknown as FormVersion;
  } catch (error) {
    console.error("[updateFormVersion] Error updating form version:", error);
    throw error;
  }
}

// ===================== FORM RESPONSES =====================

/** Archive duplicate student/company responses for a form, keeping only the most recent per student or company. */
export async function archiveDuplicateResponsesForForm(formId: string): Promise<{ archived: number }> {
  try {
    const id = num(formId);
    if (id == null) return { archived: 0 };

    const responses = await prisma.formResponse.findMany({
      where: { formVersion: { form_id: id }, ...NOT_ARCHIVED },
      select: { id: true, data: true, company_id: true, submitted_at: true },
      orderBy: { submitted_at: "desc" },
    });

    // Group by dedupe key: company_id for company forms, _student_id for student forms
    const byKey = new Map<string, typeof responses>();
    for (const r of responses) {
      const data = r.data as Record<string, unknown> | null;
      const studentId = data?._student_id;
      const key = r.company_id
        ? `company:${r.company_id}`
        : studentId != null
          ? `student:${String(studentId)}`
          : undefined;
      if (key) {
        const list = byKey.get(key) ?? [];
        list.push(r);
        byKey.set(key, list);
      }
    }

    // Keep the first of each group (most recent by sort), archive the rest.
    const toArchive: number[] = [];
    for (const [, list] of byKey) {
      if (list.length <= 1) continue;
      for (const r of list.slice(1)) toArchive.push(r.id);
    }

    if (toArchive.length === 0) return { archived: 0 };

    const { count } = await prisma.formResponse.updateMany({
      where: { id: { in: toArchive } },
      data: { archived: true },
    });
    return { archived: count };
  } catch (error) {
    console.error("[archiveDuplicateResponsesForForm] Error:", error);
    throw error;
  }
}

/** Relations Directus expanded on a response listing. */
const RESPONSE_INCLUDE = {
  company: { select: { id: true, name: true } },
  formVersion: { select: { id: true, version_number: true, form: { select: { name: true } } } },
} as const;

export async function listFormResponses(formVersionId: string, opts?: {
  limit?: number;
  page?: number;
}) {
  try {
    const versionId = num(formVersionId);
    if (versionId == null) return [] as unknown as FormResponse[];
    const { limit = 25, page = 1 } = opts ?? {};

    return (await prisma.formResponse.findMany({
      where: { form_version_id: versionId, ...NOT_ARCHIVED },
      include: RESPONSE_INCLUDE,
      orderBy: { submitted_at: "desc" },
      // Callers pass limit: -1 to mean "everything". Passed through as
      // `take: -1`, Prisma reads it as "the last row" and returns one response,
      // which is what the single-version CSV export and QR stats used to get.
      ...(limit > 0 ? { take: limit, skip: (page - 1) * limit } : {}),
    })) as unknown as FormResponse[];
  } catch (error) {
    console.error("Error listing form responses:", error);
    throw error;
  }
}

/** Counts previously fetched every row and took .length; this is a COUNT. */
export async function getFormResponsesTotalCount(formVersionId: string) {
  try {
    const versionId = num(formVersionId);
    if (versionId == null) return 0;
    return await prisma.formResponse.count({
      where: { form_version_id: versionId, ...NOT_ARCHIVED },
    });
  } catch (error) {
    console.error("Error counting form responses:", error);
    return 0;
  }
}

export async function getFirstFormResponse(formVersionId: string) {
  try {
    const versionId = num(formVersionId);
    if (versionId == null) return null;
    const row = await prisma.formResponse.findFirst({
      where: { form_version_id: versionId, ...NOT_ARCHIVED },
      select: { submitted_at: true },
      orderBy: { submitted_at: "asc" },
    });
    // Directus returned an ISO string here and callers store it in string state.
    return row ? { submitted_at: row.submitted_at?.toISOString() ?? null } : null;
  } catch (error) {
    console.error("Error getting first form response:", error);
    return null;
  }
}

export async function getLatestFormResponse(formVersionId: string) {
  try {
    const versionId = num(formVersionId);
    if (versionId == null) return null;
    const row = await prisma.formResponse.findFirst({
      where: { form_version_id: versionId, ...NOT_ARCHIVED },
      select: { submitted_at: true },
      orderBy: { submitted_at: "desc" },
    });
    // Directus returned an ISO string here and callers store it in string state.
    return row ? { submitted_at: row.submitted_at?.toISOString() ?? null } : null;
  } catch (error) {
    console.error("Error getting latest form response:", error);
    return null;
  }
}

/**
 * Get a student's latest response across the given form versions.
 *
 * The Directus version fetched every response for those versions (all 5398 in
 * the production dataset) and scanned for a match in JavaScript. The student
 * filter now runs in the database.
 */
export async function getStudentLatestFormResponseForForm(
  studentId: string,
  versionIds: string[],
  /** Only responses submitted from this moment on; see cvBookResponseWindowStart(). */
  opts?: { since?: Date | null }
): Promise<{ id: string; form_version_id: string; data: Record<string, unknown>; attendant_uuid?: string } | null> {
  if (versionIds.length === 0) return null;
  try {
    const ids = nums(versionIds);
    if (ids.length === 0) return null;

    const match = await prisma.formResponse.findFirst({
      where: {
        form_version_id: { in: ids },
        ...(opts?.since ? { submitted_at: { gte: opts.since } } : {}),
        // Both of these are OR-shaped, so they are combined with AND rather
        // than spread into one object (see the note on NOT_ARCHIVED).
        AND: [NOT_ARCHIVED, studentIdMatch(studentId)],
      },
      select: { id: true, form_version_id: true, data: true, attendant_uuid: true },
      orderBy: { submitted_at: "desc" },
    });

    return match
      ? {
          id: String(match.id),
          form_version_id: String(match.form_version_id),
          data: (match.data as Record<string, unknown>) ?? {},
          attendant_uuid: match.attendant_uuid ?? undefined,
        }
      : null;
  } catch (error) {
    console.error("[getStudentLatestFormResponseForForm] Error:", error);
    return null;
  }
}

/**
 * Whether one of this student's own form responses holds the file -- how a
 * student may still open the CV they uploaded once it is private. The UUID is
 * checked before it reaches the query, and the student match mirrors
 * studentIdMatch().
 */
export async function studentHasFileInResponses(
  studentId: string | number,
  fileId: string
): Promise<boolean> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId)) return false;
  const sid = String(studentId);
  const rows = await prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM form_responses
    WHERE COALESCE(data->>'_student_id', data->>'student_id') = ${sid}
      AND data::text LIKE ${`%"${fileId}"%`}
    LIMIT 1`;
  return rows.length > 0;
}

export type ScanningColumns = {
  university?: string;
  faculty?: string;
  master?: string;
  year_of_study?: string;
};

/** Get event registration form response data for students. Returns Map<studentId, { data, scanning_columns }>. */
export async function getStudentFormResponseDataForEvent(
  eventId: string,
  studentIds: string[]
): Promise<Map<string, { data: Record<string, unknown>; scanning_columns?: ScanningColumns }>> {
  if (studentIds.length === 0) return new Map();
  const idSet = new Set(studentIds.map(String));
  try {
    // metadata.is_event_registration / event_id live inside a jsonb blob, so the
    // versions are selected in application code as before.
    const versions = await prisma.formVersion.findMany({
      select: { id: true, metadata: true },
    });

    const versionIds: number[] = [];
    const versionToScanningColumns = new Map<number, ScanningColumns>();
    for (const v of versions) {
      const meta = v.metadata as
        | { is_event_registration?: boolean; event_id?: string; scanning_columns?: ScanningColumns }
        | null;
      if (meta?.is_event_registration && String(meta.event_id) === String(eventId)) {
        versionIds.push(v.id);
        if (meta.scanning_columns) versionToScanningColumns.set(v.id, meta.scanning_columns);
      }
    }
    if (versionIds.length === 0) return new Map();

    const responses = await prisma.formResponse.findMany({
      where: { form_version_id: { in: versionIds }, ...NOT_ARCHIVED },
      select: { id: true, form_version_id: true, data: true, submitted_at: true },
      orderBy: { submitted_at: "desc" },
    });

    const byStudent = new Map<string, { data: Record<string, unknown>; scanning_columns?: ScanningColumns }>();
    for (const r of responses) {
      const data = r.data as Record<string, unknown> | null;
      const fromData = data?._student_id ?? data?.student_id;
      const sid = fromData != null ? String(fromData) : null;
      if (sid != null && idSet.has(sid) && !byStudent.has(sid)) {
        byStudent.set(sid, {
          data: data ?? {},
          scanning_columns:
            r.form_version_id != null ? versionToScanningColumns.get(r.form_version_id) : undefined,
        });
      }
    }
    return byStudent;
  } catch (error) {
    console.error("[Forms] getStudentFormResponseDataForEvent Error:", error);
    return new Map();
  }
}

/** One event a student registered for, as /student/registrations lists it. */
export type StudentEventRegistration = {
  /** The form response id. */
  id: string;
  submitted_at: string | null;
  form: {
    id: string;
    name: string;
    slug: string | null;
    /**
     * Whether /forms/<slug> still shows *this* registration: the form is
     * active, has an active version, and that version registers for the same
     * event. (A form reused for a later edition shows that edition instead.)
     */
    viewable: boolean;
    /** viewable, and the active version's deadline has not passed. */
    editable: boolean;
    deadline: string | null;
  };
  /** Null when the version names no event or the event was deleted. */
  event: {
    id: string;
    name: string | null;
    status: string;
    date: string | null;
    start_hour: string | null;
    end_hour: string | null;
    location: string | null;
    series_key: string | null;
    /** Whether a public page exists for it (it still needs status "published"). */
    has_page: boolean;
  } | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every event a student registered for, newest submission first. Past events
 * are included.
 *
 * Registrations have no foreign key to the student or the event: the student
 * sits in `data` (see studentIdMatch()) and the event in the version's
 * metadata (`is_event_registration`, `event_id`). Both filters still run in
 * the database, so only this student's rows are loaded. The admin form builder
 * writes the flag as a boolean, but the submit action also accepts the string
 * "true" (toBoolFlag), so both are matched.
 *
 * A resubmit updates the student's response in place, so a form normally holds
 * one per student; if older duplicates survived, only the newest per form is
 * kept -- it is the one /forms/<slug> shows.
 */
export async function listStudentEventRegistrations(
  studentId: string | number
): Promise<StudentEventRegistration[]> {
  try {
    const rows = await prisma.formResponse.findMany({
      where: {
        AND: [NOT_ARCHIVED, studentIdMatch(studentId)],
        formVersion: {
          is: {
            OR: [
              { metadata: { path: ["is_event_registration"], equals: true } },
              { metadata: { path: ["is_event_registration"], equals: "true" } },
            ],
          },
        },
      },
      select: {
        id: true,
        submitted_at: true,
        formVersion: {
          select: {
            metadata: true,
            form: {
              select: {
                id: true,
                name: true,
                slug: true,
                is_active: true,
                formVersions: {
                  where: { is_active: true },
                  select: { metadata: true },
                  orderBy: { version_number: "desc" },
                  take: 1,
                },
              },
            },
          },
        },
      },
      orderBy: [{ submitted_at: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    });

    const seenForms = new Set<number>();
    const latest = rows.filter((r) => {
      const formId = r.formVersion?.form?.id;
      if (formId == null) return false;
      if (seenForms.has(formId)) return false;
      seenForms.add(formId);
      return true;
    });

    const eventIdOf = (metadata: unknown): string | null => {
      const id = (metadata as FormMetadata | null)?.event_id;
      return id != null && UUID_RE.test(String(id)) ? String(id) : null;
    };

    // A malformed id would make Postgres reject the whole uuid IN (...) list.
    const eventIds = [...new Set(latest.map((r) => eventIdOf(r.formVersion?.metadata)).filter((id): id is string => !!id))];
    const events = eventIds.length
      ? await prisma.careerEvent.findMany({
          where: { id: { in: eventIds } },
          select: {
            id: true,
            name: true,
            status: true,
            date: true,
            start_hour: true,
            end_hour: true,
            location: true,
            series_key: true,
            careerEventPages: { select: { id: true }, take: 1 },
          },
        })
      : [];
    const eventById = new Map(events.map((e) => [e.id, e]));

    const now = new Date();
    return latest.map((r) => {
      const form = r.formVersion!.form!;
      const eventId = eventIdOf(r.formVersion?.metadata);
      const event = eventId ? eventById.get(eventId) : undefined;
      const activeMeta = (form.formVersions[0]?.metadata ?? null) as FormMetadata | null;
      const open = form.is_active !== false && form.formVersions.length > 0;
      const deadline = typeof activeMeta?.deadline === "string" && activeMeta.deadline ? activeMeta.deadline : null;
      const deadlinePassed = deadline != null && !Number.isNaN(new Date(deadline).getTime()) && now > new Date(deadline);
      // A form reused for a later edition points its active version at another
      // event; submitting there would move this registration to that event, so
      // the form is not offered for it.
      const sameEvent = eventId != null && eventIdOf(activeMeta) === eventId;
      const viewable = open && sameEvent && !!form.slug;

      return {
        id: String(r.id),
        submitted_at: r.submitted_at ? r.submitted_at.toISOString() : null,
        form: {
          id: String(form.id),
          name: form.name,
          slug: form.slug,
          viewable,
          editable: viewable && !deadlinePassed,
          deadline,
        },
        event: event
          ? {
              id: event.id,
              name: event.name,
              status: event.status,
              date: shapeDate(event.date),
              start_hour: shapeTime(event.start_hour),
              end_hour: shapeTime(event.end_hour),
              location: event.location,
              series_key: event.series_key,
              has_page: event.careerEventPages.length > 0,
            }
          : null,
      };
    });
  } catch (error) {
    console.error("[listStudentEventRegistrations] Error:", error);
    throw error;
  }
}

// Fetch responses across all versions of a form
export async function listFormResponsesForAllVersions(formId: string, opts?: {
  limit?: number;
  page?: number;
}) {
  try {
    const id = num(formId);
    if (id == null) return [] as unknown as FormResponse[];
    const { limit = 25, page = 1 } = opts ?? {};

    return (await prisma.formResponse.findMany({
      where: { formVersion: { form_id: id }, ...NOT_ARCHIVED },
      include: RESPONSE_INCLUDE,
      orderBy: { submitted_at: "desc" },
      // Callers pass limit: -1 to mean "everything"; Prisma expresses that by
      // omitting `take`.
      ...(limit > 0 ? { take: limit, skip: (page - 1) * limit } : {}),
    })) as unknown as FormResponse[];
  } catch (error) {
    console.error("Error listing form responses for all versions:", error);
    throw error;
  }
}

export async function getFormResponsesTotalCountForAllVersions(formId: string) {
  try {
    const id = num(formId);
    if (id == null) return 0;
    return await prisma.formResponse.count({
      where: { formVersion: { form_id: id }, ...NOT_ARCHIVED },
    });
  } catch (error) {
    console.error("Error counting form responses for all versions:", error);
    return 0;
  }
}

export async function getFirstFormResponseForAllVersions(formId: string) {
  try {
    const id = num(formId);
    if (id == null) return null;
    const row = await prisma.formResponse.findFirst({
      where: { formVersion: { form_id: id }, ...NOT_ARCHIVED },
      select: { submitted_at: true },
      orderBy: { submitted_at: "asc" },
    });
    return row ? { submitted_at: row.submitted_at?.toISOString() ?? null } : null;
  } catch (error) {
    console.error("Error getting first form response for all versions:", error);
    return null;
  }
}

export async function getLatestFormResponseForAllVersions(formId: string) {
  try {
    const id = num(formId);
    if (id == null) return null;
    const row = await prisma.formResponse.findFirst({
      where: { formVersion: { form_id: id }, ...NOT_ARCHIVED },
      select: { submitted_at: true },
      orderBy: { submitted_at: "desc" },
    });
    return row ? { submitted_at: row.submitted_at?.toISOString() ?? null } : null;
  } catch (error) {
    console.error("Error getting latest form response for all versions:", error);
    return null;
  }
}

export async function createFormResponse(data: {
  form_version_id: string;
  user_id?: string;
  data: Record<string, unknown>;
  attachments?: string[];
}) {
  try {
    const versionId = num(data.form_version_id);
    if (versionId == null) throw new Error("Invalid form version id");

    // `attachments` and `user_id` have no column on form_responses; Directus
    // accepted and discarded them, so they are dropped here too.
    const { form_version_id: _v, user_id: _u, attachments: _a, data: payload, ...rest } = data as Record<string, any>;

    return (await prisma.formResponse.create({
      data: {
        ...rest,
        form_version_id: versionId,
        data: payload as Prisma.InputJsonValue,
        submitted_at: new Date(),
      },
    })) as unknown as FormResponse;
  } catch (error) {
    console.error("Error creating form response:", error);
    throw error;
  }
}

export async function updateFormResponse(
  id: string,
  data: Partial<{
    data: Record<string, unknown>;
    submitter_first_name?: string;
    submitter_last_name?: string;
    submitter_email?: string;
  }>
) {
  try {
    const responseId = num(id);
    if (responseId == null) throw new Error("Invalid form response id");
    const { data: payload, ...rest } = data as Record<string, any>;

    return (await prisma.formResponse.update({
      where: { id: responseId },
      data: {
        ...rest,
        ...(payload !== undefined ? { data: payload as Prisma.InputJsonValue } : {}),
      },
    })) as unknown as FormResponse;
  } catch (error) {
    console.error("Error updating form response:", error);
    throw error;
  }
}

export async function deleteFormResponse(id: string) {
  try {
    const responseId = num(id);
    if (responseId == null) return true;
    await prisma.$transaction(async (tx) => {
      await tx.attendantScan.deleteMany({ where: { form_response_id: responseId } });
      await tx.cvBookFavourite.deleteMany({ where: { form_response: responseId } });
      await tx.cvBookScreening.deleteMany({ where: { form_response: responseId } });
      await tx.formResponse.delete({ where: { id: responseId } });
    });
    return true;
  } catch (error) {
    console.error("Error deleting form response:", error);
    throw error;
  }
}

/**
 * Non-archived response counts for many forms at once, keyed by form id; a
 * form without responses is absent. The forms list shows a count on every row
 * and loads every form, so counting form by form would be one query per form.
 */
export async function countFormResponsesByForm(formIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const ids = nums(formIds);
  if (ids.length === 0) return counts;
  try {
    // groupBy cannot group on a relation's column, so group per version and
    // add the versions up per form.
    const [versions, groups] = await Promise.all([
      prisma.formVersion.findMany({
        where: { form_id: { in: ids } },
        select: { id: true, form_id: true },
      }),
      prisma.formResponse.groupBy({
        by: ["form_version_id"],
        where: { AND: [NOT_ARCHIVED, { formVersion: { form_id: { in: ids } } }] },
        _count: { _all: true },
      }),
    ]);
    const formOfVersion = new Map(versions.map((v) => [v.id, v.form_id]));
    for (const group of groups) {
      const formId = group.form_version_id == null ? null : formOfVersion.get(group.form_version_id);
      if (formId == null) continue;
      const key = String(formId);
      counts.set(key, (counts.get(key) ?? 0) + group._count._all);
    }
    return counts;
  } catch (error) {
    console.error("Error counting form responses:", error);
    return counts; // Counts show as 0 on error rather than breaking the UI
  }
}

export async function countFormVersionResponses(formVersionId: string, _usePublic = false) {
  try {
    const versionId = num(formVersionId);
    if (versionId == null) return 0;
    return await prisma.formResponse.count({
      where: { form_version_id: versionId, ...NOT_ARCHIVED },
    });
  } catch (error) {
    console.error("Error counting form version responses:", error);
    return 0; // Return 0 on error to avoid breaking the UI
  }
}

/**
 * `attendant_uuid` is the scan link (`/attendant/<uuid>`, and the check-in
 * barcode without hyphens). Only a NULL or empty one may be filled in: a
 * student may already hold a QR code for the old value, and companies' scans
 * point at it. The condition sits in the UPDATE itself, so two requests racing
 * for the same row cannot both write.
 */
const MISSING_ATTENDANT_UUID = { OR: [{ attendant_uuid: null }, { attendant_uuid: "" }] };

/**
 * Gives one response a scan link if it has none, and returns the link it ends
 * up with. `issued` is true only when this call created it, so a caller can
 * send the ticket mail exactly once.
 */
export async function ensureAttendantUuid(
  responseId: string | number
): Promise<{ uuid: string | null; issued: boolean }> {
  const id = num(responseId);
  if (id == null) return { uuid: null, issued: false };
  const { count } = await prisma.formResponse.updateMany({
    where: { id, ...MISSING_ATTENDANT_UUID },
    data: { attendant_uuid: crypto.randomUUID() },
  });
  const row = await prisma.formResponse.findUnique({
    where: { id },
    select: { attendant_uuid: true },
  });
  return { uuid: row?.attendant_uuid || null, issued: count > 0 };
}

/**
 * Initialize UUIDs for existing form responses that don't have them.
 * Only processes responses for event registration forms.
 *
 * Safe to run any number of times: an existing UUID is never replaced. The
 * admin responses page and the QR mailing run it on their own, because a
 * response sent before the form became an event registration (the toggle edits
 * the active version in place) otherwise never gets a link -- BR-43.
 */
export async function initializeAttendantUuids(formId?: string) {
  try {
    const scopedFormId = formId ? num(formId) : null;

    const versions = await prisma.formVersion.findMany({
      where: scopedFormId != null ? { form_id: scopedFormId } : undefined,
      select: { id: true, metadata: true },
    });

    const eventRegistrationVersionIds = versions
      .filter((v) => (v.metadata as { is_event_registration?: boolean } | null)?.is_event_registration)
      .map((v) => v.id);

    if (eventRegistrationVersionIds.length === 0) {
      return {
        success: true,
        message: formId
          ? "No event registration versions found for this form."
          : "No event registration forms found.",
        updated: 0,
      };
    }

    const responses = await prisma.formResponse.findMany({
      where: {
        form_version_id: { in: eventRegistrationVersionIds },
        ...MISSING_ATTENDANT_UUID,
      },
      select: { id: true },
    });

    if (responses.length === 0) {
      return { success: true, message: "All responses already have UUIDs.", updated: 0 };
    }

    let updated = 0;
    const errors: string[] = [];
    for (const response of responses) {
      try {
        // Conditional, so a UUID a submission set in the meantime is kept.
        const { count } = await prisma.formResponse.updateMany({
          where: { id: response.id, ...MISSING_ATTENDANT_UUID },
          data: { attendant_uuid: crypto.randomUUID() },
        });
        updated += count;
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        errors.push(`Failed to update response ${response.id}: ${errorMsg}`);
      }
    }

    return {
      success: true,
      message: `Successfully initialized ${updated} response(s) with UUIDs.`,
      updated,
      errors: errors.length > 0 ? errors : undefined,
    };
  } catch (error) {
    console.error("Error initializing attendant UUIDs:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to initialize UUIDs",
      updated: 0,
    };
  }
}

// ===================== COMPANY FORMS =====================

/**
 * Company forms for an event, restricted to the options a company holds.
 *
 * Assignment is decided by the ACTIVE version's option_ids only: if an older
 * version was assigned to many options but the active one to a few, only those
 * few apply. `is_company_form`, `event_id` and `option_ids` all live inside the
 * version's jsonb metadata, so the selection stays in application code.
 *
 * The Directus version wrapped this in a network-error retry loop with
 * exponential backoff; a local database connection does not need it.
 */
export async function getCompanyFormsForEvent(
  eventId: string,
  companyOptionIds: string[],
  _retries = 2,
  /** When true, only return forms explicitly assigned via option_ids (excludes forms with empty option_ids) */
  requireOptionAssignment = false
) {
  try {
    const forms = await prisma.form.findMany({
      where: { is_active: true },
      include: FORM_INCLUDE,
    });

    const companyForms: Array<{
      id: string;
      name: string;
      display_name: string | null;
      slug: string;
      description?: string;
      metadata: FormMetadata;
      activeVersion: { id: string; version_number: number; schema: FormSchema };
    }> = [];

    // Option ids may arrive as strings, numbers or { id } objects.
    const normalizeOptionId = (id: unknown): string => {
      if (id == null) return "";
      if (typeof id === "string") return id;
      if (typeof id === "number") return String(id);
      if (typeof id === "object" && id !== null && "id" in id) return String((id as { id: unknown }).id);
      return String(id);
    };
    const companyOptionIdSet = new Set(companyOptionIds.map(normalizeOptionId).filter(Boolean));

    for (const form of forms) {
      const activeVersion = form.formVersions.find((v) => v.is_active);
      if (!activeVersion) continue;

      const metadata = activeVersion.metadata as FormMetadata | null;
      if (!metadata?.is_company_form) continue;
      if (String(metadata.event_id) !== String(eventId)) continue;

      const rawOptionIds = metadata.option_ids || [];
      if (requireOptionAssignment && rawOptionIds.length === 0) continue;
      if (rawOptionIds.length > 0) {
        const requiredIds = rawOptionIds.map(normalizeOptionId).filter(Boolean);
        const hasRequiredOption = requiredIds.some((optId) => companyOptionIdSet.has(optId));
        if (!hasRequiredOption) continue;
      }

      companyForms.push({
        id: String(form.id),
        name: form.name,
        display_name: form.display_name,
        slug: form.slug ?? "",
        description: form.description ?? undefined,
        metadata,
        activeVersion: {
          id: String(activeVersion.id),
          version_number: activeVersion.version_number,
          schema: activeVersion.schema as unknown as FormSchema,
        },
      });
    }

    return companyForms;
  } catch (error) {
    console.error("[getCompanyFormsForEvent] Error fetching company forms:", error);
    return [];
  }
}

/** Get ALL company forms for an event (for admin floorplan filtering). No company option filter. */
export async function getAllCompanyFormsForEvent(eventId: string) {
  try {
    const forms = await prisma.form.findMany({
      where: { is_active: true },
      include: FORM_INCLUDE,
    });

    const companyForms: Array<{
      id: string;
      name: string;
      slug: string;
      activeVersion: { id: string; version_number: number; schema: FormSchema };
    }> = [];

    for (const form of forms) {
      const activeVersion = form.formVersions.find((v) => v.is_active);
      if (!activeVersion) continue;

      const metadata = activeVersion.metadata as FormMetadata | null;
      if (!metadata?.is_company_form) continue;
      if (String(metadata.event_id) !== String(eventId)) continue;

      companyForms.push({
        id: String(form.id),
        name: form.name,
        slug: form.slug ?? "",
        activeVersion: {
          id: String(activeVersion.id),
          version_number: activeVersion.version_number,
          schema: activeVersion.schema as unknown as FormSchema,
        },
      });
    }

    return companyForms;
  } catch (error) {
    console.error("[getAllCompanyFormsForEvent] Error:", error);
    return [];
  }
}

/** Normalize for matching: trim, collapse spaces, lowercase, strip content in brackets. Treat "others" same as "other". */
function normalizeForMatch(s: string): string {
  let r = (s ?? "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\{[^}]*\}/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (r === "others") return "other";
  return r;
}

function valueMatchesOption(fieldValue: unknown, optionValue: string): boolean {
  if (fieldValue === optionValue) return true;
  if (fieldValue != null && String(fieldValue) === optionValue) return true;
  const normOpt = normalizeForMatch(optionValue);
  if (fieldValue != null && normalizeForMatch(String(fieldValue)) === normOpt) return true;
  if (Array.isArray(fieldValue)) {
    const arr = fieldValue as unknown[];
    const baseMatch = arr.some(
      (v) => v === optionValue || (v != null && normalizeForMatch(String(v)) === normOpt)
    );
    if (baseMatch) return true;
    // Match fac:facId:masterId with stored masterId (legacy forms may store just master id)
    const facMasterMatch = optionValue.match(/^fac:[^:]+:([^:]+)$/);
    if (facMasterMatch) {
      const masterId = facMasterMatch[1];
      if (arr.some((v) => v != null && String(v).trim() === masterId)) return true;
    }
    return false;
  }
  // Match fac:facId:masterId with stored masterId (legacy forms may store just master id)
  const facMasterMatch = optionValue.match(/^fac:[^:]+:([^:]+)$/);
  if (facMasterMatch && fieldValue != null) {
    const masterId = facMasterMatch[1];
    if (String(fieldValue).trim() === masterId) return true;
  }
  return false;
}

/** Get company IDs that have a form response where the given field matches the option value.
 * Form response data is keyed by field.name, not field.id. Uses normalized matching for master-degrees. */
export async function getCompanyIdsMatchingFormFieldOption(
  formVersionId: string,
  fieldName: string,
  optionValue: string
): Promise<string[]> {
  try {

    const responses = await prisma.formResponse.findMany({
      where: {
        form_version_id: Number(formVersionId),
        company_id: { not: null },
        ...NOT_ARCHIVED,
      },
      select: { id: true, company_id: true, data: true },
      orderBy: { submitted_at: "desc" },
    }) as unknown as Array<{ id: string; company_id: string | { id: string }; data: Record<string, unknown> }>;

    // Keep only latest response per company (responses sorted by -submitted_at)
    const latestByCompany = new Map<string, Record<string, unknown>>();
    for (const r of responses) {
      const companyId = typeof r.company_id === "string" ? r.company_id : r.company_id?.id;
      if (!companyId || latestByCompany.has(companyId)) continue;
      latestByCompany.set(companyId, r.data ?? {});
    }

    const companyIds: string[] = [];
    for (const [companyId, data] of latestByCompany) {
      const fieldValue = data[fieldName];
      if (valueMatchesOption(fieldValue, optionValue)) {
        companyIds.push(String(companyId));
      }
    }

    console.log("[floorplan-category] getCompanyIdsMatchingFormFieldOption", {
      formVersionId,
      fieldName,
      optionValue,
      totalResponses: latestByCompany.size,
      matchingCount: companyIds.length,
    });
    return companyIds;
  } catch (error) {
    console.error("[getCompanyIdsMatchingFormFieldOption] Error:", error);
    return [];
  }
}

/** Get form response field values for companies. Returns Map<companyId, displayValue>. Uses single form version. */
export async function getCompanyFormFieldValues(
  formVersionId: string,
  fieldName: string
): Promise<Record<string, string>> {
  try {

    const responses = await prisma.formResponse.findMany({
      where: {
        form_version_id: Number(formVersionId),
        company_id: { not: null },
        ...NOT_ARCHIVED,
      },
      select: { id: true, company_id: true, data: true },
      orderBy: { submitted_at: "desc" },
    }) as unknown as Array<{ id: string; company_id: string | { id: string }; data: Record<string, unknown> }>;

    const latestByCompany = new Map<string, Record<string, unknown>>();
    for (const r of responses) {
      const companyId = typeof r.company_id === "string" ? r.company_id : r.company_id?.id;
      if (!companyId || latestByCompany.has(companyId)) continue;
      latestByCompany.set(companyId, r.data ?? {});
    }

    const result: Record<string, string> = {};
    for (const [companyId, data] of latestByCompany) {
      const fieldValue = data[fieldName];
      if (fieldValue == null || fieldValue === "") continue;
      const display =
        Array.isArray(fieldValue)
          ? (fieldValue as unknown[]).map(String).join(", ")
          : String(fieldValue);
      if (display) result[companyId] = display;
    }
    return result;
  } catch (error) {
    console.error("[getCompanyFormFieldValues] Error:", error);
    return {};
  }
}

/** Get form response field values for companies across ALL form versions. Uses latest response per company. */
export async function getCompanyFormFieldValuesFromForm(
  formId: string,
  fieldName: string
): Promise<Record<string, string>> {
  try {

    const versions = await listFormVersionsForServer(formId);
    const versionIds = versions.map((v) => v.id);
    if (versionIds.length === 0) return {};

    const responses = await prisma.formResponse.findMany({
      where: {
        form_version_id: { in: nums(versionIds) },
        company_id: { not: null },
        ...NOT_ARCHIVED,
      },
      select: { id: true, company_id: true, data: true, submitted_at: true },
      orderBy: { submitted_at: "desc" },
    }) as unknown as Array<{ company_id: string | { id: string }; data: Record<string, unknown> }>;

    const latestByCompany = new Map<string, Record<string, unknown>>();
    for (const r of responses) {
      const companyId = typeof r.company_id === "string" ? r.company_id : r.company_id?.id;
      if (!companyId || latestByCompany.has(companyId)) continue;
      latestByCompany.set(companyId, r.data ?? {});
    }

    const result: Record<string, string> = {};
    for (const [companyId, data] of latestByCompany) {
      const fieldValue = data[fieldName];
      if (fieldValue == null || fieldValue === "") continue;
      const display =
        Array.isArray(fieldValue)
          ? (fieldValue as unknown[]).map(String).join(", ")
          : String(fieldValue);
      if (display) result[companyId] = display;
    }
    return result;
  } catch (error) {
    console.error("[getCompanyFormFieldValuesFromForm] Error:", error);
    return {};
  }
}

export type FloorplanCategoryOption = { value: string; label: string; logo?: string };
export type FloorplanCategoryOptionGroup = { groupLabel: string; options: FloorplanCategoryOption[] };

/** Get floorplan category options from masters and faculties only. Returns grouped when faculties enabled. */
export async function getFloorplanCategoryOptions(
  categoryFields: Array<{ formId: string; formVersionId: string; fieldName: string }>
): Promise<{ groups: FloorplanCategoryOptionGroup[] }> {
  try {
    const { listMasters, listFaculties } = await import("@/lib/repos/features");
    const { buildMasterDegreeOptionsGrouped, normalizeFaculties } = await import("@/lib/utils/master-degree-options");

    const masters = (await listMasters({ limit: 300, sort: "name" })) ?? [];
    const rawFaculties = (await listFaculties({ limit: 100, sort: "name" })) ?? [];
    const faculties = normalizeFaculties(rawFaculties);

    let includeFaculties = false;
    for (const { formId, formVersionId, fieldName } of categoryFields) {
      const form = await getFormById(formId);
      if (!form?.form_versions) continue;
      const version = form.form_versions.find((v) => v.id === formVersionId) as FormVersion & { schema?: { fields?: FormField[] } };
      const field = version?.schema?.fields?.find((f) => f.name === fieldName);
      if (field?.type === "master-degrees") {
        includeFaculties = field.masterDegreesIncludeFaculties ?? false;
        break;
      }
    }

    const groups = buildMasterDegreeOptionsGrouped(masters, faculties, includeFaculties);
    return { groups };
  } catch (error) {
    console.error("[getFloorplanCategoryOptions] Error:", error);
    return { groups: [] };
  }
}

/**
 * Every company's canonical floorplan-category values, from the latest response
 * per company in each configured form field. Uses the same logic as
 * getCompanyMasterDegreesFromFormBatch: all form versions, normalize label->value.
 *
 * The public floorplan sends this map to the browser once and filters there,
 * instead of asking the server again on every category click.
 */
export async function getCompanyFloorplanCategoryValues(
  categoryFields: Array<{ formId: string; formVersionId: string; fieldName: string }>
): Promise<Map<string, Set<string>>> {
  const companyCanonicalValues = new Map<string, Set<string>>();
  try {
    const { listMasters, listFaculties } = await import("@/lib/repos/features");
    const { normalizeMasterDegreesValues, normalizeFaculties } = await import("@/lib/utils/master-degree-options");
    const { buildMasterDegreeOptionsForForm } = await import("@/lib/utils/master-degree-options");

    const masters = (await listMasters({ limit: 300, sort: "name" })) ?? [];
    const rawFaculties = (await listFaculties({ limit: 100, sort: "name" })) ?? [];
    const faculties = normalizeFaculties(rawFaculties);

    const extractVal = (v: unknown): string | null => {
      if (v == null) return null;
      if (typeof v === "string" && v.trim()) return v.trim();
      if (typeof v === "object" && v !== null) {
        const o = v as Record<string, unknown>;
        const id = o.id ?? o.value ?? o.name ?? o.label;
        if (id != null && String(id).trim()) return String(id).trim();
      }
      return null;
    };

    for (const { formId, formVersionId, fieldName } of categoryFields) {
      const form = await getFormById(formId);
      const version = form?.form_versions?.find((v) => v.id === formVersionId) as FormVersion & { schema?: { fields?: FormField[] } };
      const field = version?.schema?.fields?.find((f) => f.name === fieldName);
      const includeFaculties = field?.masterDegreesIncludeFaculties ?? false;
      const isMultiple = field?.masterDegreesMultiple ?? false;
      const formOpts = buildMasterDegreeOptionsForForm(masters, faculties, includeFaculties);

      const versions = await listFormVersionsForServer(formId);
      const versionIds = versions.map((v) => v.id);
      if (versionIds.length === 0) continue;
      const responses = await prisma.formResponse.findMany({
        where: {
          form_version_id: { in: nums(versionIds) },
          company_id: { not: null },
          ...NOT_ARCHIVED,
        },
        select: { id: true, company_id: true, data: true },
        orderBy: { submitted_at: "desc" },
      }) as unknown as Array<{ company_id: string | { id: string }; data: Record<string, unknown> }>;
      const latestByCompany = new Map<string, Record<string, unknown>>();
      for (const r of responses) {
        const companyId = typeof r.company_id === "string" ? r.company_id : r.company_id?.id;
        if (!companyId || latestByCompany.has(companyId)) continue;
        latestByCompany.set(companyId, r.data ?? {});
      }
      for (const [companyId, data] of latestByCompany) {
        const fieldValue = data[fieldName];
        if (fieldValue == null) continue;
        const items = Array.isArray(fieldValue) ? fieldValue : [fieldValue];
        const values = items.map(extractVal).filter((s): s is string => !!s);
        const normalized = normalizeMasterDegreesValues(values, formOpts, isMultiple, { masters, faculties });
        const set = companyCanonicalValues.get(companyId) ?? new Set<string>();
        for (const v of normalized) set.add(v);
        companyCanonicalValues.set(companyId, set);
      }
    }
  } catch (error) {
    console.error("[getCompanyFloorplanCategoryValues] Error:", error);
  }
  return companyCanonicalValues;
}

/** Get company categories (interested study fields) from form responses. Returns Map<companyId, string[]> of display labels for matching. */
export async function getCompanyCategoriesFromFormResponses(
  categoryFields: Array<{ formId: string; formVersionId: string; fieldName: string }>
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (categoryFields.length === 0) return result;
  try {
    const { listMasters, listFaculties } = await import("@/lib/repos/features");
    const { normalizeFaculties, resolveMasterDegreeValueToDisplayLabel } = await import("@/lib/utils/master-degree-options");

    const masters = (await listMasters({ limit: 300, sort: "name" })) ?? [];
    const rawFaculties = (await listFaculties({ limit: 100, sort: "name" })) ?? [];
    const faculties = normalizeFaculties(rawFaculties);

    const extractVal = (v: unknown): string | null => {
      if (v == null) return null;
      if (typeof v === "string" && v.trim()) return v.trim();
      if (typeof v === "object" && v !== null) {
        const o = v as Record<string, unknown>;
        const id = o.id ?? o.value ?? o.name ?? o.label;
        if (id != null && String(id).trim()) return String(id).trim();
      }
      return null;
    };

    for (const { formId, fieldName } of categoryFields) {
      const versions = await listFormVersionsForServer(formId);
      const versionIds = versions.map((v) => v.id);
      if (versionIds.length === 0) continue;
      const responses = await prisma.formResponse.findMany({
        where: {
          form_version_id: { in: nums(versionIds) },
          company_id: { not: null },
          ...NOT_ARCHIVED,
        },
        select: { id: true, company_id: true, data: true },
        orderBy: { submitted_at: "desc" },
      }) as unknown as Array<{ company_id: string | { id: string }; data: Record<string, unknown> }>;
      const latestByCompany = new Map<string, Record<string, unknown>>();
      for (const r of responses) {
        const companyId = typeof r.company_id === "string" ? r.company_id : r.company_id?.id;
        if (!companyId || latestByCompany.has(companyId)) continue;
        latestByCompany.set(companyId, r.data ?? {});
      }
      for (const [companyId, data] of latestByCompany) {
        const fieldValue = data[fieldName];
        if (fieldValue == null) continue;
        const items = Array.isArray(fieldValue) ? fieldValue : [fieldValue];
        const labels = items
          .map((v) => {
            const s = extractVal(v);
            if (!s) return null;
            return resolveMasterDegreeValueToDisplayLabel(s, masters, faculties) || s;
          })
          .filter((x): x is string => !!x);
        const existing = result.get(companyId) ?? [];
        result.set(companyId, [...new Set([...existing, ...labels])]);
      }
    }
    return result;
  } catch (error) {
    console.error("[getCompanyCategoriesFromFormResponses] Error:", error);
    return result;
  }
}

/** Batch version: get master/faculty logos for multiple companies at once. Returns Record<companyId, string[]>. */
export async function getCompanyMasterDegreesFromFormBatch(
  categoryFields: Array<{ formId: string; formVersionId: string; fieldName: string }>,
  companyIds: string[]
): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  if (companyIds.length === 0) return result;
  try {
    const { listMasters, listFaculties } = await import("@/lib/repos/features");
    const { resolveLogosForValue, extractLogoId, normalizeFaculties } = await import("@/lib/utils/master-degree-options");

    const { groups } = await getFloorplanCategoryOptions(categoryFields);
    const opts = groups.flatMap((g) => g.options);
    const masters = (await listMasters({ limit: 300, sort: "name" })) ?? [];
    const rawFaculties = (await listFaculties({ limit: 100, sort: "name" })) ?? [];
    const faculties = normalizeFaculties(rawFaculties);

    type LogoSource = "master" | "faculty" | "other";
    const logoSourceOrder: Record<LogoSource, number> = { master: 0, faculty: 1, other: 2 };
    const getSourceFromValue = (v: string): LogoSource => {
      const facMaster = v.match(/^fac:([^:]+):([^:]+)$/);
      if (facMaster) return "master";
      const facOnly = v.match(/^fac:([^:]+)$/);
      if (facOnly) {
        const f = faculties?.find((x) => String(x.id) === facOnly[1]);
        if (!f) return "faculty";
        if (/^others?$/i.test((f.name ?? "").trim())) return "other";
        const hasMasters = (f.masters ?? []).length > 0;
        return hasMasters ? "master" : "faculty";
      }
      return "master";
    };
    const getSourceFromOptValue = (optValue: string): LogoSource => {
      if (optValue.match(/^fac:[^:]+:[^:]+$/)) return "master";
      const facOnly = optValue.match(/^fac:([^:]+)$/);
      if (facOnly) {
        const f = faculties?.find((x) => String(x.id) === facOnly[1]);
        if (f && /^others?$/i.test((f.name ?? "").trim())) return "other";
        return "faculty";
      }
      return "master";
    };

    const extractVal = (v: unknown): string | null => {
      if (v == null) return null;
      if (typeof v === "string" && v.trim()) return v.trim();
      if (typeof v === "object" && v !== null) {
        const o = v as Record<string, unknown>;
        const id = o.id ?? o.value ?? o.name ?? o.label;
        if (id != null && String(id).trim()) return String(id).trim();
      }
      return null;
    };

    const companyDataByFormId = new Map<string, Map<string, Record<string, unknown>>>();
    const formIdsSeen = new Set<string>();
    for (const { formId } of categoryFields) {
      if (formIdsSeen.has(formId)) continue;
      formIdsSeen.add(formId);
      const versions = await listFormVersionsForServer(formId);
      const versionIds = versions.map((v) => v.id);
      if (versionIds.length === 0) continue;
      const responses = await prisma.formResponse.findMany({
        where: {
          form_version_id: { in: nums(versionIds) },
          company_id: { in: companyIds },
          ...NOT_ARCHIVED,
        },
        select: { id: true, company_id: true, data: true },
        orderBy: { submitted_at: "desc" },
      }) as unknown as Array<{ company_id: string | { id: string }; data: Record<string, unknown> }>;
      const byCompany = new Map<string, Record<string, unknown>>();
      companyDataByFormId.set(formId, byCompany);
      for (const r of responses) {
        const companyId = typeof r.company_id === "string" ? r.company_id : r.company_id?.id;
        if (!companyId || byCompany.has(companyId)) continue;
        byCompany.set(companyId, r.data ?? {});
      }
    }

    for (const companyId of companyIds) {
      const valuesSeen = new Set<string>();
      const orderedValues: string[] = [];
      for (const { formId, fieldName } of categoryFields) {
        const byCompany = companyDataByFormId.get(formId);
        const data = byCompany?.get(companyId) ?? {};
        const fieldValue = data[fieldName];
        if (Array.isArray(fieldValue)) {
          for (const v of fieldValue) {
            const s = extractVal(v);
            if (s && !valuesSeen.has(s)) {
              valuesSeen.add(s);
              orderedValues.push(s);
            }
          }
        } else {
          const s = extractVal(fieldValue);
          if (s && !valuesSeen.has(s)) {
            valuesSeen.add(s);
            orderedValues.push(s);
          }
        }
      }

      const logoEntries: Array<{ logoId: string; source: LogoSource }> = [];
      const seen = new Set<string>();
      for (const val of orderedValues) {
        const masterNameFromLabel = val.includes(" - ") ? val.split(" - ").pop()?.trim() : null;
        const matchingOpts = opts.filter((o) =>
          o.value === val || o.label === val ||
          (masterNameFromLabel && (o.label === masterNameFromLabel || normalizeForMatch(o.label) === normalizeForMatch(masterNameFromLabel))) ||
          normalizeForMatch(o.value) === normalizeForMatch(val) ||
          normalizeForMatch(o.label) === normalizeForMatch(val) ||
          valueMatchesOption(val, o.value) ||
          (o.value.match(/^fac:[^:]+:([^:]+)$/)?.[1] === val.trim())
        );
        if (matchingOpts.length > 0) {
          for (const opt of matchingOpts) {
            const facOnly = opt.value.match(/^fac:([^:]+)$/);
            if (facOnly) {
              const f = faculties?.find((x) => String(x.id) === facOnly[1]);
              if (f && (f.masters ?? []).length > 0) continue;
            }
            let logo = extractLogoId(opt.logo);
            if (!logo && opt.value.match(/^fac:[^:]+:([^:]+)$/)) {
              const masterId = opt.value.split(":")[2];
              const m = masters.find((x) => String(x.id) === masterId);
              logo = extractLogoId(m?.logo);
            }
            if (!logo && /^[0-9a-f-]{36}$/i.test(opt.value)) {
              const m = masters.find((x) => String(x.id) === opt.value);
              logo = extractLogoId(m?.logo);
            }
            if (logo && !seen.has(logo)) {
              seen.add(logo);
              logoEntries.push({ logoId: logo, source: getSourceFromOptValue(opt.value) });
            }
          }
        } else {
          const resolved = resolveLogosForValue(val, masters, faculties);
          const source = getSourceFromValue(val);
          for (const logo of resolved) {
            if (logo && !seen.has(logo)) {
              seen.add(logo);
              logoEntries.push({ logoId: logo, source });
            }
          }
        }
      }
      logoEntries.sort((a, b) => logoSourceOrder[a.source] - logoSourceOrder[b.source]);
      result[companyId] = logoEntries.map((e) => e.logoId);
    }
    return result;
  } catch (error) {
    console.error("[getCompanyMasterDegreesFromFormBatch] Error:", error);
    return {};
  }
}

export async function getCompanyFormBySlugAndEvent(eventId: string, slug: string) {
  try {
    // Get form by slug
    const forms = (
      await prisma.form.findMany({
        where: { slug, is_active: true },
        include: FORM_INCLUDE,
        take: 1,
      })
    ).map((r) => shapeForm(r)!) as Form[];

    if (forms.length === 0) return null;

    const form = forms[0];
    // Find version that matches this event (prefer active version if it matches)
    const versions = form.form_versions || [];
    const eventMatchingVersions = versions.filter((v) => {
      const meta = (v as FormVersion & { metadata?: FormMetadata })?.metadata;
      return meta?.is_company_form && String(meta.event_id) === String(eventId);
    });
    const activeVersion = eventMatchingVersions.find((v) => v.is_active) ?? eventMatchingVersions[0];
    if (!activeVersion) return null;

    const metadata = (activeVersion as FormVersion & { metadata?: FormMetadata })?.metadata;
    if (!metadata?.is_company_form) return null;
    if (metadata.event_id !== eventId) return null;

    if (String(metadata.event_id) !== String(eventId)) return null;

    return {
      id: form.id,
      name: form.name,
      display_name: form.display_name ?? null,
      slug: form.slug,
      description: form.description,
      metadata,
      activeVersion: {
        id: activeVersion.id,
        version_number: activeVersion.version_number,
        schema: activeVersion.schema,
      },
    };
  } catch (error) {
    console.error("[getCompanyFormBySlugAndEvent] Error fetching company form:", error);
    return null;
  }
}

/** Batch check form completion for multiple companies. Returns Map<companyId, Set<formVersionId>> */
export async function checkCompanyFormCompletionBatch(
  companyIds: string[],
  formVersionIds: string[]
): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  companyIds.forEach((id) => result.set(id, new Set()));
  if (companyIds.length === 0 || formVersionIds.length === 0) return result;
  try {
    const responses = await prisma.formResponse.findMany({
      where: {
        company_id: { in: companyIds },
        form_version_id: { in: nums(formVersionIds) },
      },
      select: { form_version_id: true, company_id: true },
    }) as unknown as Array<{ form_version_id: string; company_id: string }>;
    for (const r of responses) {
      const set = result.get(r.company_id);
      if (set) set.add(r.form_version_id);
    }
    return result;
  } catch (error) {
    console.error("[checkCompanyFormCompletionBatch] Error:", error);
    return result;
  }
}

/** Batch check: has company completed ANY version of these forms? Returns Map<companyId, Set<formId>> */
export async function checkCompanyFormCompletionByFormIdsBatch(
  companyIds: string[],
  formIds: string[]
): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  companyIds.forEach((id) => result.set(id, new Set()));
  if (companyIds.length === 0 || formIds.length === 0) return result;
  try {
    const formVersions = await prisma.formVersion.findMany({
      where: { form_id: { in: nums(formIds) } },
      select: { id: true, form_id: true },
    }) as unknown as Array<{ id: string; form_id: string }>;
    if (formVersions.length === 0) return result;
    const formVersionIds = formVersions.map((fv) => fv.id);
    const formVersionToFormId = new Map(formVersions.map((fv) => [fv.id, fv.form_id]));
    const responses = await prisma.formResponse.findMany({
      where: {
        company_id: { in: companyIds },
        form_version_id: { in: nums(formVersionIds) },
      },
      select: { form_version_id: true, company_id: true },
    }) as unknown as Array<{ form_version_id: string; company_id: string }>;
    for (const r of responses) {
      const formId = formVersionToFormId.get(r.form_version_id);
      const set = result.get(r.company_id);
      if (formId && set) set.add(formId);
    }
    return result;
  } catch (error) {
    console.error("[checkCompanyFormCompletionByFormIdsBatch] Error:", error);
    return result;
  }
}

/** Batch check form completion with compulsory support.
 * For compulsory forms: company must have completed this version OR any newer version (version_number >= compulsory).
 * Earlier (lower) versions do not count.
 * For non-compulsory forms: any version counts as complete.
 * Returns Map<companyId, Set<formId>> */
export async function checkCompanyFormCompletionBatchWithCompulsory(
  companyIds: string[],
  forms: Array<{ formId: string; formVersionId: string; versionNumber?: number; isCompulsory?: boolean }>
): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  companyIds.forEach((id) => result.set(id, new Set()));
  if (companyIds.length === 0 || forms.length === 0) return result;

  const compulsoryForms = forms.filter((f) => f.isCompulsory && f.versionNumber != null);
  const nonCompulsoryForms = forms.filter((f) => !f.isCompulsory);

  try {
    // For compulsory forms: this version OR any newer version (version_number >= compulsory) counts
    if (compulsoryForms.length > 0) {
          for (const form of compulsoryForms) {
        const formVersions = (await prisma.formVersion.findMany({
          where: {
            form_id: Number(form.formId),
            version_number: { gte: form.versionNumber! },
          },
          select: { id: true },
        })) as unknown as Array<{ id: string }>;
        const versionIds = formVersions.map((v) => v.id);
        if (versionIds.length === 0) continue;
        const batch = await checkCompanyFormCompletionBatch(companyIds, versionIds);
        for (const [companyId, completedVersionIds] of batch) {
          const set = result.get(companyId);
          if (set && completedVersionIds.size > 0) set.add(form.formId);
        }
      }
    }

    // For non-compulsory forms: any version counts
    if (nonCompulsoryForms.length > 0) {
      const nonCompulsoryFormIds = nonCompulsoryForms.map((f) => f.formId);
      const nonCompulsoryBatch = await checkCompanyFormCompletionByFormIdsBatch(companyIds, nonCompulsoryFormIds);
      for (const [companyId, formIds] of nonCompulsoryBatch) {
        const set = result.get(companyId);
        if (set) {
          for (const fid of formIds) set.add(fid);
        }
      }
    }

    return result;
  } catch (error) {
    console.error("[checkCompanyFormCompletionBatchWithCompulsory] Error:", error);
    return result;
  }
}

export async function getLatestCompanyFormResponse(formVersionId: string, companyId: string) {
  try {
    // Use server client to ensure we can always read company-linked responses

    // Get the most recent response for this specific form version and company
    // Sort by submitted_at descending to ensure we get the latest submission
    const responses = (await prisma.formResponse.findMany({
      where: { form_version_id: Number(formVersionId), company_id: companyId },
      orderBy: { submitted_at: "desc" }, // Most recent first
      take: 1,
    })) as unknown as FormResponse[];

    return responses[0] ?? null;
  } catch (error) {
    console.error("[getLatestCompanyFormResponse] Error fetching latest company form response:", error);
    return null;
  }
}

export async function getLatestCompanyFormResponseForForm(formId: string, companyId: string) {
  try {

    // Get the most recent response across ALL versions of this form for this company
    // Sort by submitted_at descending to ensure we get the latest submission regardless of version
    const responses = (await prisma.formResponse.findMany({
      where: { company_id: companyId, formVersion: { form_id: Number(formId) } },
      orderBy: { submitted_at: "desc" }, // Most recent first
      take: 1,
    })) as unknown as FormResponse[];

    return responses[0] ?? null;
  } catch (error) {
    console.error("[getLatestCompanyFormResponseForForm] Error fetching latest company form response for form:", error);
    return null;
  }
}




/* ------------------------------------------------------------------ *
 * Admin form mailings and exports (send QR emails, reminders, ZIP)
 * ------------------------------------------------------------------ */

/** A form version with its form, or null. */
export async function getFormVersionWithForm(formVersionId: string) {
  const id = Number(formVersionId);
  if (!Number.isSafeInteger(id)) return null;
  return prisma.formVersion.findUnique({ where: { id }, include: { form: true } });
}

/** A version's live responses that have an attendant QR code. */
export async function listAttendantResponses(formVersionId: string) {
  return prisma.formResponse.findMany({
    where: {
      form_version_id: Number(formVersionId),
      archived: { not: true },
      attendant_uuid: { not: null },
    },
    select: { id: true, data: true, attendant_uuid: true },
  });
}

/**
 * Stamps `_qr_email_sent_at` into a response's data. Re-reads the data first so
 * an edit made while the mailing ran is not overwritten.
 */
export async function markQrEmailSent(responseId: number, fallbackData: Record<string, unknown>): Promise<void> {
  const fresh = await prisma.formResponse.findUnique({
    where: { id: responseId },
    select: { data: true },
  });
  await prisma.formResponse.update({
    where: { id: responseId },
    data: {
      data: {
        ...((fresh?.data || fallbackData) as Record<string, unknown>),
        _qr_email_sent_at: new Date().toISOString(),
      } as Prisma.InputJsonValue,
    },
  });
}

/** Every version's schema, newest first. */
export async function listFormVersionSchemas(formId: string) {
  return prisma.formVersion.findMany({
    where: { form_id: Number(formId) },
    select: { id: true, schema: true },
    orderBy: { version_number: "desc" },
  });
}

/** Live responses across the given versions (data only). */
export async function listLiveResponsesForVersions(versionIds: Array<string | number>) {
  return prisma.formResponse.findMany({
    where: {
      form_version_id: { in: versionIds.map(Number) },
      archived: { not: true },
    },
    select: { id: true, data: true, form_version_id: true },
  });
}

export async function getFormSlug(formId: string): Promise<string | null> {
  const form = await prisma.form.findUnique({ where: { id: Number(formId) }, select: { slug: true } });
  return form?.slug ?? null;
}

/* ------------------------------------------------------------------ *
 * Form reminders (BR-65): who still has to fill a company form in
 * ------------------------------------------------------------------ */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A company that still has to fill a company form in. */
export type CompanyMissingFormResponse = {
  id: string;
  name: string | null;
  /**
   * When the company came to have to fill the form in: the creation date of
   * its first sold sale linked to the event or, when the version names
   * options, of its first sale of one of them, whichever is later. Sales keep
   * no "sold at", so a sale created earlier and sold later counts from its
   * creation. Null only if no such sale has a date. The automatic reminders
   * wait for it (firstReminderDueFrom()).
   */
  assigned_at: Date | null;
};

/**
 * The companies that must fill in the company form `formVersionId` belongs to
 * and have not, judged on that version's settings. The single definition
 * behind the responses page's "incomplete" list, its manual reminder dialog
 * (/api/admin/forms/<id>/reminder-recipients) and the automatic reminders
 * (/api/cron/form-reminders), so what an admin previews is what gets mailed.
 *
 * - Who must: the companies of the version's `event_id`
 *   (attendingCompaniesWhere(), as the event's company list), narrowed to
 *   those holding one of its `option_ids` when it names any.
 * - Who has: the rule the company dashboard shows "done" by
 *   (checkCompanyFormCompletionBatchWithCompulsory()) -- for a mandatory
 *   (`is_compulsory`) version a response to it or a newer version, otherwise a
 *   response to any version of the form. Unlike the dashboard, archived
 *   responses do not count here, as on the responses page: a company whose
 *   only qualifying response is archived shows "done" on its dashboard yet is
 *   still listed (and reminded).
 *
 * Null when the version does not exist or is not a company form linked to an
 * event -- there is nobody to remind.
 */
export async function listCompaniesMissingFormResponse(
  formVersionId: string | number
): Promise<CompanyMissingFormResponse[] | null> {
  const id = num(formVersionId);
  if (id == null) return null;
  const version = await prisma.formVersion.findUnique({
    where: { id },
    select: { form_id: true, version_number: true, metadata: true },
  });
  const metadata = (version?.metadata ?? null) as FormMetadata | null;
  if (!version?.form_id || !metadata?.is_company_form) return null;
  const eventId = metadata.event_id ? String(metadata.event_id) : "";
  if (!UUID_PATTERN.test(eventId)) return null;

  // Option ids are stored as typed by the editor; anything that is not a uuid
  // could never match and would make Postgres reject the whole query.
  const optionIds = (Array.isArray(metadata.option_ids) ? metadata.option_ids : [])
    .map((o) => String(o))
    .filter((o) => UUID_PATTERN.test(o));
  const namesOptions = Array.isArray(metadata.option_ids) && metadata.option_ids.length > 0;
  if (namesOptions && optionIds.length === 0) return [];

  const completedVersions: Prisma.FormVersionWhereInput = {
    form_id: version.form_id,
    ...(metadata.is_compulsory === true ? { version_number: { gte: version.version_number } } : {}),
  };

  // The option filter needs the same academic year as the attendance filter:
  // a sale is per (company, option, year), so without it a company that bought
  // the option in an earlier year would count. Reuse the year
  // attendingCompaniesWhere() resolved rather than resolving it again.
  const attending = await attendingCompaniesWhere(eventId);
  const academicYearId = attending.companyCareerEventOptions.some.academic_year_id;

  const rows = await prisma.company.findMany({
    where: {
      AND: [
        attending,
        optionIds.length > 0
          ? {
              companyCareerEventOptions: {
                some: { academic_year_id: academicYearId, status: "sold", career_event_option_id: { in: optionIds } },
              },
            }
          : {},
        { formResponses: { none: { AND: [NOT_ARCHIVED, { formVersion: completedVersions }] } } },
      ],
    },
    select: {
      id: true,
      name: true,
      // The sales behind both conditions above, for assigned_at.
      companyCareerEventOptions: {
        where: {
          academic_year_id: academicYearId,
          status: "sold",
          OR: [
            { careerEventOption: { careerEventOptionEvents: { some: { career_event_id: eventId } } } },
            ...(optionIds.length > 0 ? [{ career_event_option_id: { in: optionIds } }] : []),
          ],
        },
        select: {
          date_created: true,
          career_event_option_id: true,
          careerEventOption: {
            select: { careerEventOptionEvents: { where: { career_event_id: eventId }, select: { career_event_id: true }, take: 1 } },
          },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  const earliest = (dates: Date[]) =>
    dates.length > 0 ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null;
  return rows.map(({ companyCareerEventOptions: sales, ...company }) => {
    const attendingSince = earliest(
      sales.filter((s) => s.careerEventOption.careerEventOptionEvents.length > 0).map((s) => s.date_created)
    );
    const optionSince =
      optionIds.length > 0
        ? earliest(sales.filter((s) => optionIds.includes(s.career_event_option_id)).map((s) => s.date_created))
        : attendingSince;
    const assigned_at =
      attendingSince && optionSince
        ? new Date(Math.max(attendingSince.getTime(), optionSince.getTime()))
        : attendingSince ?? optionSince;
    return { ...company, assigned_at };
  });
}

/**
 * The responses page's "Company Completion Status" cards, for the company form
 * version `statsVersionId`:
 *
 * - `completed`: companies with a live response in `scope` (the whole form, or
 *   one version), whether or not the version asks for them.
 * - `incomplete`: companies of the version's `event_id`, narrowed to those
 *   holding one of its `option_ids` when it names any, without such a response.
 *
 * Counted here because the browser used to download every company of the event
 * (with the full company include) and every response of the form just to count
 * them. Null when the version is not a company form linked to an event.
 */
export async function getCompanyFormCompletionStats(
  scope: { formId: string } | { versionId: string },
  statsVersionId: string
): Promise<{ completed: number; incomplete: number } | null> {
  const versionId = num(statsVersionId);
  if (versionId == null) return null;
  const version = await prisma.formVersion.findUnique({ where: { id: versionId }, select: { metadata: true } });
  const metadata = (version?.metadata ?? null) as FormMetadata | null;
  const eventId = metadata?.event_id ? String(metadata.event_id) : "";
  if (!metadata?.is_company_form || !UUID_PATTERN.test(eventId)) return null;

  const scopeId = num("formId" in scope ? scope.formId : scope.versionId);
  if (scopeId == null) return null;
  const inScope: Prisma.FormResponseWhereInput =
    "formId" in scope ? { formVersion: { form_id: scopeId } } : { form_version_id: scopeId };
  const responded: Prisma.FormResponseWhereInput = { AND: [NOT_ARCHIVED, inScope] };

  // Option ids are stored as typed by the editor; anything that is not a uuid
  // could never match and would make Postgres reject the whole query.
  const namesOptions = Array.isArray(metadata.option_ids) && metadata.option_ids.length > 0;
  const optionIds = (namesOptions ? metadata.option_ids! : []).map((o) => String(o)).filter((o) => UUID_PATTERN.test(o));

  const attending = await attendingCompaniesWhere(eventId);
  const academicYearId = attending.companyCareerEventOptions.some.academic_year_id;

  const [completed, incomplete] = await Promise.all([
    prisma.formResponse
      .groupBy({ by: ["company_id"], where: { AND: [responded, { company_id: { not: null } }] } })
      .then((groups) => groups.length),
    namesOptions && optionIds.length === 0
      ? Promise.resolve(0)
      : prisma.company.count({
          where: {
            AND: [
              attending,
              optionIds.length > 0
                ? {
                    companyCareerEventOptions: {
                      some: { academic_year_id: academicYearId, status: "sold", career_event_option_id: { in: optionIds } },
                    },
                  }
                : {},
              { formResponses: { none: responded } },
            ],
          },
        }),
  ]);
  return { completed, incomplete };
}

/** A form with automatic reminders switched on, and what the cron needs of it. */
export type FormWithReminders = {
  id: number;
  name: string;
  display_name: string | null;
  slug: string | null;
  created_at: Date | null;
  /** Raw; read it with parseReminderSettings(). */
  reminder_settings: unknown;
  activeVersion: { id: number; created_at: Date | null; metadata: FormMetadata | null } | null;
};

/**
 * Enabled forms whose `reminder_settings.enabled` is true. A disabled form is
 * left out: companies cannot open it, so a reminder would link to nothing.
 */
export async function listFormsWithRemindersEnabled(): Promise<FormWithReminders[]> {
  const rows = await prisma.form.findMany({
    where: { is_active: true, reminder_settings: { path: ["enabled"], equals: true } },
    select: {
      id: true,
      name: true,
      display_name: true,
      slug: true,
      created_at: true,
      reminder_settings: true,
      formVersions: {
        where: { is_active: true },
        select: { id: true, created_at: true, metadata: true },
        orderBy: { version_number: "desc" },
        take: 1,
      },
    },
    orderBy: { id: "asc" },
  });
  return rows.map(({ formVersions, ...form }) => {
    const v = formVersions[0];
    return {
      ...form,
      activeVersion: v ? { id: v.id, created_at: v.created_at, metadata: v.metadata as FormMetadata | null } : null,
    };
  });
}

/** When each company was last sent an automatic reminder for the form. */
export async function listFormReminderSends(formId: number): Promise<Map<string, Date>> {
  const rows = await prisma.formReminderSend.findMany({
    where: { form_id: formId },
    select: { company_id: true, sent_at: true },
  });
  return new Map(rows.map((r) => [r.company_id, r.sent_at]));
}

/**
 * `sent_at` matches `at` to the millisecond. Postgres keeps microseconds and a
 * JavaScript Date does not, so a row written with the column's now() default
 * never equals the Date read back from it.
 */
function sentAtIs(at: Date): Prisma.DateTimeFilter {
  return { gte: at, lt: new Date(at.getTime() + 1) };
}

/**
 * Claims the right to remind a company now by moving its `sent_at` to `now`
 * -- but only if it still holds `seen`, the value the decision to remind was
 * based on (null: no row yet). False means another run got there first, so
 * two overlapping cron calls never mail a company twice. Claimed before
 * sending; undo with releaseFormReminderSend() if no mail went out.
 */
export async function claimFormReminderSend(
  formId: number,
  companyId: string,
  seen: Date | null,
  now: Date
): Promise<boolean> {
  if (seen) {
    const { count } = await prisma.formReminderSend.updateMany({
      where: { form_id: formId, company_id: companyId, sent_at: sentAtIs(seen) },
      data: { sent_at: now },
    });
    return count === 1;
  }
  try {
    await prisma.formReminderSend.create({ data: { form_id: formId, company_id: companyId, sent_at: now } });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

/**
 * Undoes claimFormReminderSend() after every mail to the company failed, so
 * the next run tries again instead of waiting a whole interval. Leaves the
 * row alone if something else has moved it since.
 */
export async function releaseFormReminderSend(
  formId: number,
  companyId: string,
  claimedAt: Date,
  previous: Date | null
): Promise<void> {
  const where = { form_id: formId, company_id: companyId, sent_at: sentAtIs(claimedAt) };
  if (previous) {
    await prisma.formReminderSend.updateMany({ where, data: { sent_at: previous } });
  } else {
    await prisma.formReminderSend.deleteMany({ where });
  }
}
