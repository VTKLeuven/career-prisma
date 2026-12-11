"use client";

import { AlertTriangle } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  formatVersions,
  mappingWarnings,
  type CVBookFormField,
  type CVBookFormFields,
  type MappedField,
  type MappingWarning,
} from "@/lib/cv-book-mapping";

const NONE = "__none__";

function oldVersionNote(field: CVBookFormField) {
  return `old version only (${formatVersions(field.versions)})`;
}

/**
 * One field picker of the CV book mapping. The current version's fields come
 * first; fields only older versions have are listed below and labelled, not
 * hidden, because backup fields and older books map to them on purpose.
 */
export function FieldSelect({
  id,
  label,
  value,
  onChange,
  info,
  placeholder,
  optional = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  info: CVBookFormFields;
  placeholder: string;
  /** Offers "None", which clears the field. Required fields have no "None". */
  optional?: boolean;
}) {
  const current = info.fields.filter((f) => f.inActiveVersion);
  const old = info.fields.filter((f) => !f.inActiveVersion);
  const selected = value ? info.fields.find((f) => f.name === value) : undefined;

  const item = (field: CVBookFormField) => (
    <SelectItem key={field.name} value={field.name}>
      {field.label || field.name} ({field.name})
      {!field.inActiveVersion && <span className="text-muted-foreground"> — {oldVersionNote(field)}</span>}
    </SelectItem>
  );

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={optional ? value || NONE : value}
        onValueChange={(val) => onChange(val === NONE ? "" : val)}
        required={!optional}
      >
        <SelectTrigger id={id} className="w-full">
          {value ? (
            <span className="block truncate">
              {selected ? `${selected.label || selected.name} (${value})` : value}
              {selected && !selected.inActiveVersion && (
                <span className="text-amber-600 dark:text-amber-500"> — {oldVersionNote(selected)}</span>
              )}
              {!selected && <span className="text-amber-600 dark:text-amber-500"> — not in this form</span>}
            </span>
          ) : (
            <SelectValue placeholder={placeholder} />
          )}
        </SelectTrigger>
        <SelectContent>
          {optional && <SelectItem value={NONE}>None</SelectItem>}
          {current.length > 0 && (
            <SelectGroup>
              <SelectLabel>
                Current form{info.activeVersion != null ? ` (v${info.activeVersion})` : ""}
              </SelectLabel>
              {current.map(item)}
            </SelectGroup>
          )}
          {old.length > 0 && (
            <>
              {current.length > 0 && <SelectSeparator />}
              <SelectGroup>
                <SelectLabel>Only in older versions</SelectLabel>
                {old.map(item)}
              </SelectGroup>
            </>
          )}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * Warns when the CV, study or email field is missing from the current form
 * version and no backup covers it. Never blocks saving: an older book maps to
 * old fields on purpose.
 */
export function MappingWarnings({
  info,
  mapping,
}: {
  info: CVBookFormFields;
  mapping: Record<MappingWarning["key"], MappedField>;
}) {
  const warnings = mappingWarnings(info, mapping);
  if (warnings.length === 0) return null;
  return (
    <div
      role="alert"
      className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      {warnings.map((w) => (
        <p key={w.key} className="flex gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{w.message}</span>
        </p>
      ))}
    </div>
  );
}
