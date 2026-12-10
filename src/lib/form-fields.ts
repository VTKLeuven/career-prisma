// lib/form-fields.ts — helpers shared by the form builder, the public form
// pages and the responses page. Client-safe: no server-only imports.

import type { Form, FormField } from "@/lib/schema";
import {
  STUDY_PROGRAMMES,
  STUDY_YEARS,
  labelForProgramme,
  labelForYear,
} from "@/lib/study-options";

/**
 * Whether a form version is a company form. There is no column for it: the
 * form type lives in each version's jsonb metadata (`is_company_form`, written
 * as `true` by the admin create/edit dialogs), so it is per version, not per
 * form. Strict `=== true`, as the admin dialogs read it.
 */
export function isCompanyFormMetadata(
  metadata: Record<string, unknown> | null | undefined
): boolean {
  return metadata?.is_company_form === true;
}

/**
 * The name companies see for a form. Admins give forms a long internal `name`
 * for the back office; `display_name` is the clean one shown on the company
 * dashboard, the company form page and the emails companies receive. It is
 * optional, so forms without one keep showing `name`.
 *
 * Only company forms have a display name (BR-57 review), so it takes the
 * version's metadata and ignores `display_name` for any other form type --
 * a value left on a student or general form never replaces `name`.
 */
export function formDisplayName(
  form: Pick<Form, "name" | "display_name">,
  metadata: Record<string, unknown> | null | undefined
): string {
  if (!isCompanyFormMetadata(metadata)) return form.name;
  return form.display_name?.trim() || form.name;
}

/**
 * The name to show for a field wherever a column header or an error message
 * needs one. A field's title (label) is optional — several untitled inputs can
 * sit under one titled field, like "Representative names" followed by one
 * input per name — so fall back to the placeholder, then the field id.
 */
export function fieldDisplayLabel(field: Pick<FormField, "label" | "placeholder" | "name">): string {
  return field.label?.trim() || field.placeholder?.trim() || field.name;
}

/** Field types whose answer is a web link (today only `linkedin`). */
export function isUrlFieldType(type: FormField["type"]): boolean {
  return type === "linkedin";
}

/** A scheme like `https:` or `mailto:` -- but not `example.com:8080`, which is a host and port. */
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HOST_AND_PORT = /^[^:/?#]+:\d+(?:[/?#]|$)/;

export type UrlAnswerResult = { ok: true; value: string } | { ok: false; error: string };

/**
 * Normalises a URL answer (BR-71). People type `example.com` or
 * `www.linkedin.com/in/jane`, which the old `type="url"` input refused with
 * only the browser's "Please enter a URL". A value without a scheme gets
 * `https://` in front; a value that has one is left as typed. Either way the
 * result must parse as an http(s) link with a dotted host, so `javascript:`,
 * `data:` and `vbscript:` stay rejected. Empty stays empty (optional fields).
 * Used by the public form pages and, authoritatively, by
 * `submitFormResponseAction`.
 */
export function normalizeUrlAnswer(raw: unknown): UrlAnswerResult {
  const typed = typeof raw === "string" ? raw.trim() : "";
  if (!typed) return { ok: true, value: "" };

  const invalid: UrlAnswerResult = {
    ok: false,
    error: `"${typed}" is not a valid link. Enter a web address like https://example.com or example.com.`,
  };
  if (/\s/.test(typed)) return invalid;

  const hasScheme = URL_SCHEME.test(typed) && !HOST_AND_PORT.test(typed);
  const candidate = hasScheme ? typed : `https://${typed.replace(/^\/\//, "")}`;
  try {
    const url = new URL(candidate);
    const host = url.hostname;
    if (url.protocol !== "https:" && url.protocol !== "http:") return invalid;
    if (!host.includes(".") || host.startsWith(".") || host.endsWith(".")) return invalid;
  } catch {
    return invalid;
  }
  return { ok: true, value: candidate };
}

const LINKEDIN_PROFILE_URL = /^https?:\/\/(www\.)?linkedin\.com\/in\/[\w-]+\/?(\?.*)?$/i;

/**
 * Client-side check for a `linkedin` field: normalises it, then requires a
 * LinkedIn profile link. Returns the value to keep, or the message to show.
 */
export function validateLinkedInAnswer(
  field: Pick<FormField, "label" | "placeholder" | "name">,
  raw: unknown
): UrlAnswerResult {
  const result = normalizeUrlAnswer(raw);
  const label = fieldDisplayLabel(field);
  if (!result.ok) return { ok: false, error: `${label}: ${result.error}` };
  if (result.value && !LINKEDIN_PROFILE_URL.test(result.value)) {
    return {
      ok: false,
      error: `${label}: "${String(raw).trim()}" is not a LinkedIn profile link. It should look like linkedin.com/in/username.`,
    };
  }
  return result;
}

/**
 * Whether a field is an information block (BR-70): text, with links, that the
 * people filling in the form read -- not a question. It collects no answer, so
 * it is never required and is left out of every list of answers: the
 * responses table, the CSV export, the response editor and the field pickers
 * (CV book, floorplan, scanning columns).
 */
export function isInformationField(field: Pick<FormField, "type">): boolean {
  return field.type === "information";
}

/** The fields of a form that collect an answer: all but the information blocks. */
export function answerFields<T extends Pick<FormField, "type">>(fields: T[]): T[] {
  return fields.filter((field) => !isInformationField(field));
}

/**
 * Study fields store the English label, not the SSO enum value, so responses
 * read the same as any other select/checkbox answer in the table, the CSV
 * export and the CV book — none of which know about study-options.ts.
 *
 * `study-programme` is retired: the builder no longer offers it, because
 * master-degrees fields now prefill from the masters linked to a programme.
 * It still renders for the forms that already use it.
 */
export function studyFieldOptions(type: "study-programme" | "study-year"): string[] {
  return (type === "study-programme" ? STUDY_PROGRAMMES : STUDY_YEARS).map((o) => o.labelEn);
}

/**
 * A signed-in student's study info. `master_ids` / `faculty_ids` are what they
 * study, already resolved by `studentStudyIds()` (src/lib/study-choices.ts):
 * their own choice, or the masters linked to their vtk.be programmes.
 */
export type StudentStudy = {
  study_programmes: string[];
  study_years: string[];
  master_ids: string[];
  faculty_ids: string[];
};

/** The bits of a faculty the prefill needs — it comes from repos/features. */
export type PrefillFaculty = {
  id: string | number;
  masters?: Array<{ master_id: { id: string | number } | string | number | null }>;
};

/**
 * The answer a study-year (or retired study-programme) field starts with for a
 * signed-in student. Values the options do not list (an enum the SSO added
 * after study-options.ts was last synced) are dropped: a checkbox group could
 * not show them, so they would be submitted invisibly.
 */
function studyFieldPrefill(field: FormField, student: StudentStudy): string | string[] | undefined {
  if (field.type !== "study-programme" && field.type !== "study-year") return undefined;
  const options = studyFieldOptions(field.type);
  const labels = (field.type === "study-programme" ? student.study_programmes : student.study_years)
    .map(field.type === "study-programme" ? labelForProgramme : labelForYear)
    .filter((label) => options.includes(label));
  if (labels.length === 0) return undefined;
  return field.multiple ? labels : labels[0];
}

/**
 * The masters a master-degrees field starts with for a signed-in student: the
 * masters (and faculties without masters) they study, see `StudentStudy`.
 * Values are in the field's own option format — the master id, or
 * `fac:<faculty>:<master>` / `fac:<faculty>` when the field groups by faculty
 * — or the select would not recognise them. A field without faculties has no
 * option for a faculty, so a faculty choice only prefills the grouped kind.
 *
 * A single-choice field is only prefilled when exactly one value matches;
 * guessing between two would look like the student had chosen. Students who
 * have not said what they study get nothing and pick themselves.
 */
function masterDegreesPrefill(
  field: FormField,
  student: StudentStudy,
  faculties: PrefillFaculty[],
): string | string[] | undefined {
  if (field.type !== "master-degrees") return undefined;
  const masterIds = student.master_ids;

  let values: string[];
  if (field.masterDegreesIncludeFaculties) {
    // Same shape as the options FormFieldRenderer builds. A master listed under
    // several faculties is prefilled under the first one only.
    values = [];
    for (const id of masterIds) {
      const faculty = faculties.find((f) =>
        (f.masters ?? []).some((item) => {
          const mid = item?.master_id;
          return String(mid && typeof mid === "object" ? mid.id : mid) === id;
        }),
      );
      if (faculty) values.push(`fac:${faculty.id}:${id}`);
    }
    for (const id of student.faculty_ids) {
      const faculty = faculties.find((f) => String(f.id) === id);
      if (faculty && !(faculty.masters ?? []).length) values.push(`fac:${faculty.id}`);
    }
  } else {
    values = masterIds;
  }

  if (values.length === 0) return undefined;
  if (field.masterDegreesMultiple) return values;
  return values.length === 1 ? values[0] : undefined;
}

/**
 * Starting answers for every study-related field in a form, keyed by field
 * name. The form page applies them to empty fields only, so an earlier answer
 * wins, and the student can still change them.
 */
export function studyPrefillForFields(
  fields: FormField[],
  student: StudentStudy,
  faculties: PrefillFaculty[],
): Record<string, string | string[]> {
  const prefill: Record<string, string | string[]> = {};
  for (const field of fields) {
    const value =
      field.type === "master-degrees"
        ? masterDegreesPrefill(field, student, faculties)
        : studyFieldPrefill(field, student);
    if (value !== undefined) prefill[field.name] = value;
  }
  return prefill;
}
