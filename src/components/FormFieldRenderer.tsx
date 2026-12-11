"use client";

import { useState, useEffect, useMemo } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Download, FileIcon } from "lucide-react";
import type { FormField } from "@/lib/schema";
import { normalizeUrlAnswer, studyFieldOptions } from "@/lib/form-fields";
import { fileMatchesAllowedTypes } from "@/lib/utils/file-types";
import { toast } from "sonner";
import { StudyDirectionInfoButton } from "@/components/StudyDirectionInfoButton";
import { FormInformationText } from "@/components/FormInformationText";
import type { MasterDegreeChoices } from "@/lib/utils/master-degree-options";

/** `infoName` / `description` feed the study-direction info button; faculty-only options have neither. */
type MasterOption = { value: string; label: string; infoName?: string; description?: string | null };

const NO_CHOICES: MasterDegreeChoices = { masters: [], faculties: [] };

/** Normalize for matching: trim, collapse spaces, lowercase, strip content in brackets () [] {} */
function normalizeForMatch(s: unknown): string {
  return String(s ?? "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\{[^}]*\}/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

const isOtherFaculty = (name: string) => /^others?$/i.test(name.trim());
const facultyLabel = (name: string) => (isOtherFaculty(name) ? "Other" : `Fac. ${name}`);

/**
 * The question's options: the masters of Education > Master categories,
 * grouped by faculty when the field asks for it. Nothing else -- not the
 * field's own `options` strings (BR-69) -- so the list is exactly what the
 * admin configured there.
 */
function buildMasterDegreeOptions(choices: MasterDegreeChoices, includeFaculties: boolean): MasterOption[] {
  if (!includeFaculties || choices.faculties.length === 0) {
    return choices.masters.map((m) => ({ value: m.id, label: m.name, infoName: m.name, description: m.description }));
  }
  // Sort: faculties with masters first, then those without, "Other" always last
  const sortedFaculties = [...choices.faculties].sort((a, b) => {
    const aIsOther = isOtherFaculty(a.name);
    const bIsOther = isOtherFaculty(b.name);
    if (aIsOther !== bIsOther) return aIsOther ? 1 : -1;
    if (aIsOther) return 0;
    return Number(b.masters.length > 0) - Number(a.masters.length > 0);
  });
  return sortedFaculties.flatMap((faculty): MasterOption[] => {
    if (faculty.masters.length === 0) {
      return [{ value: `fac:${faculty.id}`, label: facultyLabel(faculty.name) }];
    }
    return faculty.masters.map((m) => ({
      value: `fac:${faculty.id}:${m.id}`,
      label: isOtherFaculty(faculty.name) ? `${faculty.name} - ${m.name}` : `Fac. ${faculty.name} - ${m.name}`,
      infoName: m.name,
      description: m.description,
    }));
  });
}

/** Whether a saved answer is this option: its value, or (answers saved before ids) its label. */
function answerIsOption(answer: string, option: MasterOption): boolean {
  return (
    answer === option.value ||
    answer === option.label ||
    normalizeForMatch(answer) === normalizeForMatch(option.value) ||
    normalizeForMatch(answer) === normalizeForMatch(option.label)
  );
}

/**
 * The label for a saved answer the question no longer offers: its master or
 * faculty was deleted, moved, or the field's "Add faculties" setting changed
 * after the answer was saved. Answers store ids, not names, so a deleted row's
 * name is gone; the answer is still shown, and kept, rather than dropped.
 */
function unavailableAnswerLabel(answer: string, choices: MasterDegreeChoices): string {
  const master = (id: string) => choices.masters.find((m) => m.id === id);
  const faculty = (id: string) => choices.faculties.find((f) => f.id === id);
  let label: string;
  const facMaster = answer.match(/^fac:([^:]+):([^:]+)$/);
  const facOnly = answer.match(/^fac:([^:]+)$/);
  if (facMaster) {
    const f = faculty(facMaster[1]);
    const m = master(facMaster[2]);
    label = `${f ? `${facultyLabel(f.name)} - ` : ""}${m ? m.name : "Removed master"}`;
  } else if (facOnly) {
    const f = faculty(facOnly[1]);
    label = f ? facultyLabel(f.name) : "Removed faculty";
  } else if (/^\d+$/.test(answer) || /^[0-9a-f-]{36}$/i.test(answer)) {
    label = master(answer)?.name ?? "Removed master";
  } else {
    // A label saved before answers held ids; it names itself.
    label = answer;
  }
  return `${label} (no longer available)`;
}

function MasterDegreesField({
  field,
  value,
  onChange,
  error,
  disabled,
  choices,
}: {
  field: FormField;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
  disabled?: boolean;
  choices: MasterDegreeChoices;
}) {
  const includeFaculties = field.masterDegreesIncludeFaculties ?? false;
  const isMultiple = field.masterDegreesMultiple ?? false;
  const options = useMemo(() => buildMasterDegreeOptions(choices, includeFaculties), [choices, includeFaculties]);

  // Normalize stored values from label format to value format (fac:facId:masterId) when loading
  // e.g. converted checkbox data ["Fac. X - Y"] -> ["fac:1:12"]
  useEffect(() => {
    if (options.length === 0) return;
    const items = Array.isArray(value) ? value : value != null && value !== "" ? [value] : [];
    const isCanonical = (s: string) => /^fac:[^:]+:[^:]+$/.test(s) || /^fac:[^:]+$/.test(s) || /^[0-9a-f-]{36}$/i.test(s);
    if (items.every((item) => isCanonical(String(item).trim()))) return;
    const normalized: string[] = [];
    let needsUpdate = false;
    for (const item of items) {
      const s = String(item).trim();
      if (!s) continue;
      const opt = options.find((o) => answerIsOption(s, o));
      if (opt) {
        normalized.push(opt.value);
        if (opt.value !== s) needsUpdate = true;
      } else {
        normalized.push(s);
      }
    }
    if (needsUpdate) {
      onChange(isMultiple ? normalized : normalized[0] ?? "");
    }
  }, [options, value, isMultiple, onChange]);

  const inputClassName = error ? "border-destructive" : "";

  const currentValues: string[] = Array.isArray(value)
    ? (value as unknown[]).map((v) => String(v))
    : value != null && value !== ""
      ? [String(value)]
      : [];
  // Saved answers that match no option. Shown with a marker, and kept unless
  // the user unticks or replaces them, so editing an old response loses nothing.
  const unavailable = currentValues.filter((v) => !options.some((o) => answerIsOption(v, o)));

  if (options.length === 0 && unavailable.length === 0) {
    return (
      <div className="text-sm text-muted-foreground py-2">
        No master degrees are configured. Ask an administrator to add masters and faculties.
      </div>
    );
  }

  if (isMultiple) {
    return (
      <div className="space-y-2">
        {options.map((opt, index) => {
          const checked = currentValues.some((v) => answerIsOption(v, opt));
          return (
            <div key={opt.value} className="flex items-center space-x-2">
              <Checkbox
                id={`${field.id}-${index}`}
                checked={checked}
                onCheckedChange={(isChecked) => {
                  const without = currentValues.filter((v) => !answerIsOption(v, opt));
                  onChange(isChecked === true ? [...without, opt.value] : without);
                }}
                disabled={disabled}
              />
              <Label htmlFor={`${field.id}-${index}`} className="text-sm font-normal cursor-pointer">
                {opt.label}
              </Label>
              {/* Outside the Label, so opening the info never toggles the checkbox. */}
              <StudyDirectionInfoButton name={opt.infoName ?? opt.label} description={opt.description} />
            </div>
          );
        })}
        {unavailable.map((v, index) => (
          <div key={`unavailable:${v}`} className="flex items-center space-x-2">
            <Checkbox
              id={`${field.id}-unavailable-${index}`}
              checked
              onCheckedChange={(isChecked) => {
                if (isChecked !== true) onChange(currentValues.filter((cv) => cv !== v));
              }}
              disabled={disabled}
            />
            <Label
              htmlFor={`${field.id}-unavailable-${index}`}
              className="text-sm font-normal cursor-pointer text-muted-foreground"
            >
              {unavailableAnswerLabel(v, choices)}
            </Label>
          </div>
        ))}
      </div>
    );
  }

  const strValue = currentValues[0] ?? "";
  const EMPTY_SENTINEL = "__empty__";
  const hasEmpty = !field.required;
  const matchingOption = strValue ? options.find((o) => answerIsOption(strValue, o)) : undefined;
  const selectValue =
    strValue === ""
      ? (hasEmpty ? EMPTY_SENTINEL : undefined)
      : matchingOption
        ? matchingOption.value
        : strValue;

  return (
    <div className="flex items-center gap-1">
      <Select
        value={selectValue}
        onValueChange={(v) => onChange(v === EMPTY_SENTINEL ? "" : v)}
        required={field.required}
        disabled={disabled}
      >
        {/* min-w-0 lets a long name shrink beside the info button instead of overflowing. */}
        <SelectTrigger id={field.id} className={`min-w-0 ${inputClassName}`}>
          <SelectValue placeholder={field.placeholder || "Select a master degree"} />
        </SelectTrigger>
        <SelectContent>
          {hasEmpty && <SelectItem value={EMPTY_SENTINEL}>(Empty)</SelectItem>}
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
          {strValue && !matchingOption && (
            <SelectItem value={strValue}>{unavailableAnswerLabel(strValue, choices)}</SelectItem>
          )}
        </SelectContent>
      </Select>
      {/* One info button for the chosen option; none until something is selected. */}
      {matchingOption && (
        <StudyDirectionInfoButton
          name={matchingOption.infoName ?? matchingOption.label}
          description={matchingOption.description}
        />
      )}
    </div>
  );
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter((word) => word.length > 0).length;
}

function FileDisplay({ fileId }: { fileId: string }) {
  const [fileInfo, setFileInfo] = useState<{
    type: string;
    filename: string | null;
  } | null>(null);
  const [imageError, setImageError] = useState(false);
  const fileUrl = `/api/files/${fileId}`;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/files/${fileId}/info`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setFileInfo({
            type: data.type ?? "application/octet-stream",
            filename: data.filename ?? null,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [fileId]);

  const isImage = fileInfo ? fileInfo.type?.toLowerCase().startsWith("image/") : null;
  const isPdf = fileInfo?.type?.toLowerCase() === "application/pdf";

  return (
    <div className="flex flex-col gap-2">
      {/* Image preview */}
      {isImage === true && !imageError && (
        <div className="relative w-full h-40 rounded-lg border bg-muted overflow-hidden flex items-center justify-center p-2">
          <img
            src={fileUrl}
            alt="File preview"
            className="block max-w-full max-h-full w-auto h-auto object-contain"
            onLoad={() => setImageError(false)}
            onError={() => setImageError(true)}
          />
        </div>
      )}
      {/* PDF preview */}
      {isPdf && (
        <div className="rounded-lg border bg-muted overflow-hidden min-h-[200px] max-h-64">
          <iframe
            src={`${fileUrl}#toolbar=0`}
            title="PDF preview"
            className="w-full h-64 border-0"
          />
        </div>
      )}
      {/* Generic file preview (doc, xlsx, etc.) */}
      {fileInfo && !isImage && !isPdf && (
        <div className="flex items-center gap-3 p-3 rounded-lg border bg-muted">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-background">
            <FileIcon className="h-6 w-6 text-muted-foreground" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              {fileInfo.filename || "Uploaded file"}
            </p>
            <p className="text-xs text-muted-foreground">{fileInfo.type}</p>
          </div>
        </div>
      )}
      {/* Fallback when metadata not yet loaded - try image first */}
      {!fileInfo && !imageError && (
        <div className="relative w-full h-40 rounded-lg border bg-muted overflow-hidden flex items-center justify-center p-2">
          <img
            src={fileUrl}
            alt="File preview"
            className="block max-w-full max-h-full w-auto h-auto object-contain"
            onLoad={() => setImageError(false)}
            onError={() => setImageError(true)}
          />
        </div>
      )}
      {!fileInfo && imageError && (
        <div className="flex items-center gap-3 p-3 rounded-lg border bg-muted">
          <FileIcon className="h-6 w-6 shrink-0 text-muted-foreground" />
          <span className="text-sm text-muted-foreground">File uploaded</span>
        </div>
      )}
      <a
        href={fileUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary hover:underline flex items-center gap-1 w-fit"
      >
        <Download className="h-3 w-3 shrink-0" />
        <span>View/Download</span>
      </a>
    </div>
  );
}

export function FormFieldRenderer({
  field,
  value,
  onChange,
  error,
  disabled = false,
  masterDegrees,
}: {
  field: FormField;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
  disabled?: boolean;
  /**
   * The options of a master-degrees field, loaded on the server with the form
   * (`loadMasterDegreeChoices()`). Without them the field offers nothing.
   */
  masterDegrees?: MasterDegreeChoices | null;
}) {
  const inputClassName = error ? "border-destructive" : "";

  switch (field.type) {
    case "textarea": {
      const textareaValue = value != null && value !== "" ? String(value) : "";
      const wordLimit = field.validation?.wordLimit;
      const wordCount = countWords(textareaValue);
      const isOverLimit = wordLimit && wordCount > wordLimit;

      return (
        <div className="space-y-2">
          <Textarea
            id={field.id}
            name={field.name}
            value={textareaValue}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder}
            required={field.required}
            className={isOverLimit ? "border-destructive" : inputClassName}
            rows={4}
            disabled={disabled}
          />
          {wordLimit && (
            <div className="flex items-center justify-between text-xs">
              <span className={isOverLimit ? "text-destructive" : "text-muted-foreground"}>
                {wordCount} / {wordLimit} words
              </span>
              {isOverLimit && <span className="text-destructive font-medium">Word limit exceeded</span>}
            </div>
          )}
        </div>
      );
    }

    case "email":
      return (
        <Input
          id={field.id}
          name={field.name}
          type="email"
          value={value != null && value !== "" ? String(value) : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          required={field.required}
          className={inputClassName}
          disabled={disabled}
        />
      );

    case "number":
      return (
        <Input
          id={field.id}
          name={field.name}
          type="number"
          value={value != null && value !== "" ? String(value) : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          required={field.required}
          className={inputClassName}
          min={field.validation?.min}
          max={field.validation?.max}
          disabled={disabled}
        />
      );

    case "date":
      return (
        <Input
          id={field.id}
          name={field.name}
          type="date"
          value={value != null && value !== "" ? String(value) : ""}
          onChange={(e) => onChange(e.target.value)}
          required={field.required}
          className={inputClassName}
          disabled={disabled}
        />
      );

    case "date-range": {
      const raw = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
      const dateRangeValue = {
        start: raw.start != null && raw.start !== "" ? String(raw.start) : "",
        end: raw.end != null && raw.end !== "" ? String(raw.end) : "",
      };
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <Label htmlFor={`${field.id}-start`} className="text-sm">Start Date</Label>
            <Input
              id={`${field.id}-start`}
              name={`${field.name}_start`}
              type="date"
              value={dateRangeValue.start || ""}
              onChange={(e) => onChange({ ...dateRangeValue, start: e.target.value })}
              required={field.required}
              className={inputClassName}
              disabled={disabled}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${field.id}-end`} className="text-sm">End Date</Label>
            <Input
              id={`${field.id}-end`}
              name={`${field.name}_end`}
              type="date"
              value={dateRangeValue.end || ""}
              onChange={(e) => onChange({ ...dateRangeValue, end: e.target.value })}
              required={field.required}
              min={dateRangeValue.start || undefined}
              className={inputClassName}
              disabled={disabled}
            />
          </div>
        </div>
      );
    }

    case "time":
      return (
        <Input
          id={field.id}
          name={field.name}
          type="time"
          value={value != null && value !== "" ? String(value) : ""}
          onChange={(e) => onChange(e.target.value)}
          required={field.required}
          className={inputClassName}
          disabled={disabled}
        />
      );

    case "linkedin":
      // type="text", not "url": the browser's own URL check blocked
      // `linkedin.com/in/x` with only "Please enter a URL" (BR-71). The form
      // page validates instead, and a missing https:// is added on blur.
      return (
        <Input
          id={field.id}
          name={field.name}
          type="text"
          inputMode="url"
          autoComplete="url"
          value={value != null && value !== "" ? String(value) : ""}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => {
            const result = normalizeUrlAnswer(e.target.value);
            if (result.ok && result.value !== e.target.value) onChange(result.value);
          }}
          placeholder={field.placeholder || "https://linkedin.com/in/username"}
          required={field.required}
          className={inputClassName}
          disabled={disabled}
        />
      );

    case "master-degrees":
      return (
        <MasterDegreesField
          field={field}
          value={value}
          onChange={onChange}
          error={error}
          disabled={disabled}
          choices={masterDegrees ?? NO_CHOICES}
        />
      );

    case "information":
      // Not a question: the field's content is its rich-text description, and
      // there is no input, so no value is ever set for it.
      return <FormInformationText markdown={field.description} />;

    case "study-programme":
    case "study-year":
      // A plain select or checkbox group whose options come from study-options.ts
      // rather than from the builder.
      return (
        <FormFieldRenderer
          field={{ ...field, type: field.multiple ? "checkbox" : "select", options: studyFieldOptions(field.type) }}
          value={value}
          onChange={onChange}
          error={error}
          disabled={disabled}
        />
      );

    case "select": {
      const options = field.options || [];
      const strValue = value != null && value !== "" ? String(value) : "";
      // Radix Select requires value to match a SelectItem; empty string has no matching item.
      // Use sentinel for optional fields so user can clear selection.
      const EMPTY_SENTINEL = "__empty__";
      const hasEmpty = !field.required;
      const selectValue =
        strValue === ""
          ? (hasEmpty ? EMPTY_SENTINEL : undefined)
          : options.includes(strValue)
            ? strValue
            : strValue; // value not in options (e.g. schema changed) - add as fallback item below

      return (
        <Select
          value={selectValue}
          onValueChange={(v) => onChange(v === EMPTY_SENTINEL ? "" : v)}
          required={field.required}
          disabled={disabled}
        >
          <SelectTrigger id={field.id} className={inputClassName}>
            <SelectValue placeholder={field.placeholder || "Select an option"} />
          </SelectTrigger>
          <SelectContent>
            {hasEmpty && (
              <SelectItem value={EMPTY_SENTINEL}>(Empty)</SelectItem>
            )}
            {options.map((option, index) => (
              <SelectItem key={index} value={option}>
                {option}
              </SelectItem>
            ))}
            {/* If stored value is not in options (e.g. form schema changed), show it so it displays */}
            {strValue && !options.includes(strValue) && (
              <SelectItem value={strValue}>{strValue}</SelectItem>
            )}
          </SelectContent>
        </Select>
      );
    }

    case "checkbox": {
      const options = field.options || [];
      if (options.length === 0) {
        const isChecked = value === true || value === "true" || value === "yes" || value === 1;
        return (
          <Checkbox
            id={field.id}
            checked={isChecked}
            onCheckedChange={(checked) => onChange(checked === true)}
            disabled={disabled}
          />
        );
      }
      // Multi-option checkbox: value is array of strings. Normalize for DB/JSON (array, single string, or null).
      const currentValues: string[] = Array.isArray(value)
        ? (value as unknown[]).map((v) => String(v))
        : value != null && value !== ""
          ? [String(value)]
          : [];
      return (
        <div className="space-y-2">
          {options.map((option, index) => {
            const checked = currentValues.some((v) => String(v) === option);
            return (
              <div key={index} className="flex items-center space-x-2">
                <Checkbox
                  id={`${field.id}-${index}`}
                  checked={checked}
                  onCheckedChange={(isChecked) => {
                    if (isChecked === true) {
                      onChange([...currentValues.filter((v) => String(v) !== option), option]);
                    } else {
                      onChange(currentValues.filter((v) => String(v) !== option));
                    }
                  }}
                  disabled={disabled}
                />
                <Label htmlFor={`${field.id}-${index}`} className="text-sm font-normal cursor-pointer">
                  {option}
                </Label>
              </div>
            );
          })}
        </div>
      );
    }

    case "radio": {
      const radioValue = value != null && value !== "" ? String(value) : "";
      return (
        <RadioGroup value={radioValue} onValueChange={onChange} required={field.required} disabled={disabled}>
          {(field.options || []).map((option, index) => (
            <div key={index} className="flex items-center space-x-2">
              <RadioGroupItem id={`${field.id}-${index}`} value={option} disabled={disabled} />
              <Label
                htmlFor={`${field.id}-${index}`}
                className="text-sm font-normal cursor-pointer peer-disabled:cursor-not-allowed peer-disabled:opacity-50"
              >
                {option}
              </Label>
            </div>
          ))}
        </RadioGroup>
      );
    }

    case "file": {
      const maxFileSize = field.validation?.maxFileSize || 50 * 1024 * 1024;
      const maxFileSizeMB = Math.round(maxFileSize / (1024 * 1024));
      const isMultiple = field.multiple || false;
      const allowedFileTypes = field.validation?.allowedFileTypes ?? [];
      const hasFiles =
        value != null &&
        value !== "" &&
        (!Array.isArray(value) || value.length > 0);

      return (
        <div className="flex flex-col sm:flex-row gap-4 sm:gap-6">
          <div className="flex-1 min-w-0 space-y-2">
            <Input
              id={field.id}
              name={field.name}
              type="file"
              multiple={isMultiple}
              accept={allowedFileTypes.length > 0 ? allowedFileTypes.join(",") : undefined}
              disabled={disabled}
              required={field.required && !value}
              onChange={async (e) => {
                const files = Array.from(e.target.files || []);
                if (files.length === 0) return;

                const oversizedFiles = files.filter((file) => file.size > maxFileSize);
                if (oversizedFiles.length > 0) {
                  toast.error(`Some files exceed the maximum size of ${maxFileSizeMB}MB. Please select smaller files.`);
                  e.target.value = "";
                  return;
                }

                if (allowedFileTypes.length > 0) {
                  const invalidFiles = files.filter((file) => !fileMatchesAllowedTypes(file, allowedFileTypes));
                  if (invalidFiles.length > 0) {
                    toast.error(
                      `File type not allowed: ${invalidFiles.map((file) => file.name).join(", ")}. Allowed: ${allowedFileTypes.join(", ")}`
                    );
                    e.target.value = "";
                    return;
                  }
                }

                try {
                  const uploadedIds: string[] = [];
                  for (const file of files) {
                    const formData = new FormData();
                    formData.append("file", file);
                    const response = await fetch("/api/upload", { method: "POST", body: formData });
                    if (!response.ok) {
                      const err = await response.json().catch(() => ({}));
                      throw new Error(err.error || "Upload failed");
                    }
                    const result = await response.json();
                    if (!result.id) throw new Error("Upload succeeded but no file ID returned");
                    uploadedIds.push(result.id);
                  }
                  onChange(isMultiple ? uploadedIds : uploadedIds[0]);
                } catch (error) {
                  console.error("File upload error:", error);
                  toast.error(`Failed to upload file: ${error instanceof Error ? error.message : String(error)}`);
                  e.target.value = "";
                }
              }}
              className={inputClassName}
            />
            <p className="text-xs text-muted-foreground">
              {allowedFileTypes.length > 0 ? `${allowedFileTypes.join(", ")} only · ` : ""}
              Max {maxFileSizeMB}MB{isMultiple ? " (multiple allowed)" : ""}
            </p>
            {hasFiles ? (
              <p className="text-sm text-muted-foreground font-medium">
                ✓ {isMultiple && Array.isArray(value) ? `${(value as string[]).length} file(s) uploaded` : "File uploaded"}
              </p>
            ) : null}
          </div>
          {hasFiles ? (
            <div className="shrink-0 min-w-0 w-full sm:w-56 space-y-2">
              {isMultiple && Array.isArray(value) ? (
                (value as string[]).map((id, idx) => (
                  <div key={idx}>
                    <FileDisplay fileId={typeof id === "string" ? id : String(id)} />
                  </div>
                ))
              ) : (
                <FileDisplay fileId={typeof value === "string" ? value : String(value)} />
              )}
            </div>
          ) : null}
        </div>
      );
    }

    case "text":
    default:
      return (
        <Input
          id={field.id}
          name={field.name}
          type="text"
          value={value != null && value !== "" ? String(value) : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          required={field.required}
          className={inputClassName}
          disabled={disabled}
        />
      );
  }
}
