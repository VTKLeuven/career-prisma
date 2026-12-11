// lib/cv-book-mapping.ts
//
// What the CV book mapping editor and the screening page need to know about a
// book's field mapping. A CvBook reads answers by field *name*, and a form
// keeps every version it ever had -- including copies of other forms, which
// bring all their versions along. Fields from old versions often have nearly
// the same label as the current ones, so a mapping can point at a field
// students no longer fill in, and every new CV is then silently skipped (and
// its file never marked private). These helpers say which fields are current
// and what a mapping will miss. Pure, so client components can use them too.

import type { FormField, FormVersion } from "@/lib/schema";
import { answerFields } from "@/lib/form-fields";

/** A form field offered for a CV book mapping, with the versions that have it. */
export type CVBookFormField = FormField & {
  /** Version numbers that contain this field, newest first. */
  versions: number[];
  /** In the version students fill in now (see `currentVersion`). */
  inActiveVersion: boolean;
};

export type CVBookFormFields = {
  /** The current version's fields first, in form order; then fields only older versions have. */
  fields: CVBookFormField[];
  /** The version students fill in now: the active one, else the newest. */
  activeVersion: number | null;
};

function currentVersion(versions: FormVersion[]): FormVersion | null {
  if (versions.length === 0) return null;
  const active = versions.find((v) => v.is_active);
  if (active) return active;
  return versions.reduce((a, b) => (b.version_number > a.version_number ? b : a));
}

/**
 * Every answer field across all versions, deduplicated by name like
 * getFormFieldsAcrossAllVersions(), plus which versions have each one. Fields
 * only older versions have are kept, not hidden: backup fields and older books
 * map to them on purpose.
 */
export function describeMappingFields(versions: FormVersion[]): CVBookFormFields {
  const current = currentVersion(versions);
  const newestFirst = [...versions].sort((a, b) => b.version_number - a.version_number);

  const byName = new Map<string, { field: FormField; versions: number[] }>();
  for (const version of newestFirst) {
    const fields = Array.isArray(version.schema?.fields) ? version.schema.fields : [];
    // Information blocks hold no answer, so they are never a CV book column.
    for (const field of answerFields(fields)) {
      if (!field?.name) continue;
      const seen = byName.get(field.name);
      if (!seen) {
        byName.set(field.name, { field, versions: [version.version_number] });
        continue;
      }
      if (!seen.versions.includes(version.version_number)) seen.versions.push(version.version_number);
      if (!seen.field.label && field.label) seen.field = field;
    }
  }

  const currentFields = current && Array.isArray(current.schema?.fields) ? answerFields(current.schema.fields) : [];
  const currentNames = new Set(currentFields.map((f) => f.name));

  const fields: CVBookFormField[] = [];
  // The current version's own definitions (and labels), in the order students see them.
  for (const field of currentFields) {
    const seen = byName.get(field.name);
    if (!seen || fields.some((f) => f.name === field.name)) continue;
    fields.push({ ...field, label: field.label || seen.field.label, versions: seen.versions, inActiveVersion: true });
  }
  // Then the rest, most recently used first (the map is filled newest version first).
  for (const [name, seen] of byName) {
    if (currentNames.has(name)) continue;
    fields.push({ ...seen.field, versions: seen.versions, inActiveVersion: false });
  }

  return { fields, activeVersion: current?.version_number ?? null };
}

/** [5, 4, 3, 7] -> "v3–5, v7" */
export function formatVersions(versions: number[]): string {
  const sorted = [...new Set(versions)].sort((a, b) => a - b);
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (i + 1 < sorted.length && sorted[i + 1] === sorted[i] + 1) i++;
    ranges.push(start === sorted[i] ? `v${start}` : `v${start}–${sorted[i]}`);
  }
  return ranges.join(", ");
}

export type MappedField = {
  /** Field name as stored on the book; empty when unset. */
  primary: string;
  /** Backup field name; empty when unset or when backups are off. */
  backup: string;
};

export type MappingWarning = { key: "cv" | "email" | "study"; message: string };

const WARNED_FIELDS: { key: MappingWarning["key"]; noun: string; effect: string }[] = [
  {
    key: "cv",
    noun: "CV",
    effect:
      "CVs sent with the current form will be skipped: they won't show in screening or the book, and their files won't be made private",
  },
  { key: "study", noun: "study", effect: "CVs sent with the current form will be skipped and won't show in screening" },
  {
    key: "email",
    noun: "email",
    effect: "CVs sent with the current form will have no email address, and a student's opt-out by email won't match",
  },
];

/**
 * Warnings for primary fields (CV, study, email) that the current version does
 * not have and no backup in it covers. A warning, never a block: an older book
 * maps to old fields on purpose. Names are left out: a signed-in student's
 * account name fills them in when the form has no name fields.
 */
export function mappingWarnings(
  info: CVBookFormFields,
  mapping: Record<MappingWarning["key"], MappedField>
): MappingWarning[] {
  if (info.fields.length === 0) return [];
  const byName = new Map(info.fields.map((f) => [f.name, f]));
  const current = info.activeVersion != null ? `the form's current version (v${info.activeVersion})` : "the form's current version";

  const warnings: MappingWarning[] = [];
  for (const { key, noun, effect } of WARNED_FIELDS) {
    const { primary, backup } = mapping[key];
    if (!primary) continue;
    const field = byName.get(primary);
    if (field?.inActiveVersion) continue;
    if (backup && byName.get(backup)?.inActiveVersion) continue;

    const where = field
      ? `is only in older versions (${formatVersions(field.versions)}), not in ${current}`
      : "is not in any version of this form";
    warnings.push({
      key,
      message: `The ${noun} field "${primary}" ${where}, and no backup field covers it. ${effect}. Pick a field from the current version, or ignore this if the book is meant for older responses.`,
    });
  }
  return warnings;
}

// ===================== SKIPPED RESPONSES (screening) =====================

/** Why getCVBookStudentData() left a response out: the value it found nothing in. */
export type SkipReason = "firstName" | "lastName" | "study" | "cvFileId";

/**
 * Responses a book could not show, for the screening page. Counts and field
 * names only -- never response values: those are student data, the same rule
 * as the log line in getCVBookStudentData().
 */
export type CVBookSkippedResponses = {
  /** Responses considered (one per signed-in student, every anonymous one). */
  total: number;
  reasons: { reason: SkipReason; count: number; fields: string[] }[];
};

const SKIP_NOUNS: Record<SkipReason, string> = {
  firstName: "first name",
  lastName: "last name",
  study: "study",
  cvFileId: "CV",
};

/** "no value in the CV field 'upload_your_cv' (or its backup 'cv')" */
export function describeSkipReason(r: CVBookSkippedResponses["reasons"][number]): string {
  const [primary, backup] = r.fields;
  const noun = SKIP_NOUNS[r.reason];
  if (!primary) return `no ${noun} field is mapped`;
  const fields = backup ? `'${primary}' (or its backup '${backup}')` : `'${primary}'`;
  const nameFallback = r.reason === "firstName" || r.reason === "lastName" ? ", nor in the student's account name" : "";
  return `no value in the ${noun} field ${fields}${nameFallback}`;
}
