// app/actions/forms.ts
"use server";

import {
  listForms,
  getFormById,
  getPublicFormBySlug,
  createForm,
  updateForm,
  deleteForm,
  duplicateForm,
  listFormVersions,
  getFormVersionById,
  createFormVersion,
  updateFormVersion,
  listFormResponses,
  createFormResponse,
  deleteFormResponse,
  updateFormResponse,
  countFormResponsesByForm,
  countFormVersionResponses,
  listCompaniesMissingFormResponse,
} from "@/lib/repos/forms";
import type { Form, FormVersion, FormSchema, FormMetadata, FormResponse, Student } from "@/lib/schema";
import { getCompanyById } from "@/lib/repos/company";
import { IMPORTED_CV_BOOK_METADATA_KEY } from "@/lib/repos/cv-book";
import {
  FORM_SUBMIT_SESSION_TIMEOUT_MESSAGE,
  isSessionTokenExpiredError,
} from "@/lib/form-submit-errors";
import { getUserFromCookies, requireAdminUser } from "@/lib/auth-server";
import { parseReminderSettings, validateReminderSettings } from "@/lib/form-reminders";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { loadStudentStudy } from "@/lib/student-study";
import {
  fieldDisplayLabel,
  formDisplayName,
  isUrlFieldType,
  normalizeUrlAnswer,
  studyPrefillForFields,
  type PrefillFaculty,
} from "@/lib/form-fields";
import { setEventRegistrationLink } from "@/lib/repos/event-page";
import { formPath } from "@/lib/site-path";
import { hasMasterDegreesField, loadMasterDegreeChoices } from "@/lib/masters-data";
import type { MasterDegreeChoices } from "@/lib/utils/master-degree-options";

/**
 * When a form's active version is an event's registration form, points that
 * event's page at it. Runs after every save that can change the answer — the
 * slug, the metadata, which version is active or whether the form is enabled
 * (a disabled form never sets the link) — and never fails the save: the link
 * is a convenience the admin can still set by hand.
 */
async function syncEventRegistrationLink(formId: string | number | null | undefined): Promise<void> {
  if (formId == null) return;
  try {
    const form = await getFormById(String(formId));
    // A disabled form's public page is a dead end (same check as
    // fetchPublicFormBySlugAction). Since BR-62 a copy keeps the source's active
    // version, so editing a disabled copy must not repoint the source's event.
    if (form?.is_active === false) return;
    const active = form?.form_versions?.find((v) => v.is_active);
    const meta = active?.metadata as { is_event_registration?: boolean; event_id?: string } | null | undefined;
    if (!form?.slug || !meta?.is_event_registration || !meta.event_id) return;
    await setEventRegistrationLink(String(meta.event_id), formPath(form.slug));
  } catch (error) {
    console.error("[syncEventRegistrationLink] Could not update the event's registration link:", error);
  }
}

const formIdOf = (version: FormVersion | null | undefined) =>
  (version as { form_id?: string | number } | null | undefined)?.form_id;

/** `forms.folder` is VARCHAR(120). */
const FORM_FOLDER_MAX_LENGTH = 120;

/**
 * A form's folder as typed in the admin dialog: trimmed, with an empty value
 * stored as null ("No folder") so blank and whitespace-only labels do not show
 * up as a folder of their own.
 */
function normalizeFormFolder(folder: string | null | undefined): string | null {
  const trimmed = folder?.trim() ?? "";
  if (!trimmed) return null;
  if (trimmed.length > FORM_FOLDER_MAX_LENGTH) {
    throw new Error(`Folder name is too long (max ${FORM_FOLDER_MAX_LENGTH} characters)`);
  }
  return trimmed;
}

// ===================== FORM ACTIONS =====================

export async function fetchFormsAction(opts?: {
  search?: string;
  limit?: number;
  page?: number;
  sort?: string;
}) {
  try {
    await requireAdminUser();
    const forms = await listForms(opts);
    const submissionCounts = await countFormResponsesByForm(forms.map((form) => String(form.id)));

    const mapped = forms.map((form) => {
      const activeVersion = form.form_versions?.find((v) => v.is_active) ?? null;
      const submissionCount = submissionCounts.get(String(form.id)) ?? 0;

      return {
        id: form.id,
        name: form.name,
        display_name: form.display_name ?? null,
        slug: form.slug,
        description: form.description ?? "",
        folder: form.folder ?? null,
        reminder_settings: parseReminderSettings(form.reminder_settings),
        is_active: form.is_active ?? true,
        metadata: (activeVersion as FormVersion & { metadata?: Record<string, unknown> })?.metadata, // Get metadata from active version
        created_at: form.created_at,
        updated_at: form.updated_at,
        activeVersion: activeVersion ? {
          id: activeVersion.id,
          version_number: activeVersion.version_number,
        } : null,
        versionCount: form.form_versions?.length ?? 0,
        submissionCount,
      };
    });

    return mapped;
  } catch (error) {
    console.error("[fetchFormsAction] Error fetching forms:", error);
    throw error;
  }
}

export async function fetchFormByIdAction(id: string) {
  try {
    await requireAdminUser();
    return await getFormById(id);
  } catch (error) {
    console.error("Error fetching form by id:", error);
    throw error;
  }
}

export async function createFormAction(data: {
  name: string;
  /** Company-facing name; blank means "use name". */
  display_name?: string | null;
  slug: string;
  description?: string;
  folder?: string | null;
  initialSchema?: FormSchema;
  metadata?: {
    is_event_registration?: boolean;
    event_id?: string;
    event_email_subject?: string;
    event_email_content?: string;
    event_date?: string;
    event_location?: string;
    [key: string]: unknown;
  };
}) {
  try {
    await requireAdminUser();
    console.log('[createFormAction] Received metadata:', JSON.stringify(data.metadata, null, 2));
    const form = await createForm({
      name: data.name,
      display_name: data.display_name,
      slug: data.slug,
      description: data.description,
      folder: normalizeFormFolder(data.folder),
    });
    console.log('[createFormAction] Created form:', JSON.stringify(form, null, 2));

    // Create initial version if schema provided, with metadata
    if (data.initialSchema) {
      const version = await createFormVersion({
        form_id: form.id,
        schema: data.initialSchema,
        version_number: 1,
        is_active: true,
        metadata: data.metadata, // Save metadata to form_version
      });
      console.log('[createFormAction] Created version with metadata:', (version as FormVersion & { metadata?: Record<string, unknown> })?.metadata);
      // No-op for now: new forms start disabled (forms.is_active NOT NULL DEFAULT false) and this action never passes is_active; kept for a future create-as-enabled path.
      await syncEventRegistrationLink(form.id);
    }

    return form;
  } catch (error) {
    console.error("Error creating form:", error);
    throw error;
  }
}

export async function updateFormAction(id: string, data: Partial<Form & { metadata?: Record<string, unknown> }>) {
  try {
    await requireAdminUser();
    // Only touch the folder when the caller sent one: toggling a form's status
    // sends just `is_active` and must not clear it.
    if (data.folder !== undefined) {
      data = { ...data, folder: normalizeFormFolder(data.folder) };
    }
    // Likewise reminder settings (BR-65): only the edit dialog sends them, and
    // only for a company form. Checked strictly here because updateForm()
    // writes whatever object it is given into the JSON column.
    if (data.reminder_settings !== undefined) {
      data = { ...data, reminder_settings: validateReminderSettings(data.reminder_settings) };
    }
    // If metadata is provided, we need to update the active form version instead
    if (data.metadata !== undefined) {
      // Get the form to find the active version
      const form = await getFormById(id);
      const activeVersion = form.form_versions?.find((v) => v.is_active);

      if (activeVersion) {
        // Update the form version metadata
        await updateFormVersion(activeVersion.id, { metadata: data.metadata } as Partial<FormVersion & { metadata?: Record<string, unknown> }>);
      }

      // Remove metadata from form update data
      const { metadata, ...formData } = data;
      const updated = await updateForm(id, formData);
      await syncEventRegistrationLink(id);
      return updated;
    }

    const updated = await updateForm(id, data);
    await syncEventRegistrationLink(id);
    return updated;
  } catch (error) {
    console.error("Error updating form:", error);
    throw error;
  }
}

export async function deleteFormAction(id: string) {
  try {
    await requireAdminUser();
    return await deleteForm(id);
  } catch (error) {
    console.error("Error deleting form:", error);
    throw error;
  }
}

/**
 * Copy a form with all its versions but none of its responses (BR-37). The
 * copy starts disabled -- see duplicateForm() -- so the event registration link
 * is deliberately not synced here: its active version still names the source's
 * event, and syncing would point that event's page at a form nobody can open.
 */
export async function duplicateFormAction(formId: number) {
  try {
    await requireAdminUser();
    const form = await duplicateForm(formId);
    revalidatePath("/admin/forms");
    return form;
  } catch (error) {
    console.error("[duplicateFormAction] Error duplicating form:", error);
    throw error;
  }
}

// ===================== FORM VERSION ACTIONS =====================

export async function fetchFormVersionsAction(formId: string) {
  try {
    await requireAdminUser();
    return await listFormVersions(formId);
  } catch (error) {
    console.error("Error fetching form versions:", error);
    throw error;
  }
}

export async function createFormVersionAction(data: {
  form_id: string;
  schema: FormSchema;
  is_active?: boolean;
  metadata?: FormMetadata;
}) {
  try {
    await requireAdminUser();
    // Get the next version number
    const versions = await listFormVersions(data.form_id);
    const maxVersion = Math.max(...versions.map((v) => v.version_number), 0);

    // If metadata is not provided, preserve metadata from the previous active version
    let metadataToUse = data.metadata;
    if (!metadataToUse) {
      const activeVersion = versions.find((v) => v.is_active);
      if (activeVersion && activeVersion.metadata) {
        metadataToUse = activeVersion.metadata as FormMetadata;
      }
    }

    const version = await createFormVersion({
      form_id: data.form_id,
      schema: data.schema,
      version_number: maxVersion + 1,
      is_active: data.is_active ?? false,
      metadata: metadataToUse,
    });
    if (data.is_active) await syncEventRegistrationLink(data.form_id);
    return version;
  } catch (error) {
    console.error("Error creating form version:", error);
    throw error;
  }
}

export async function updateFormVersionAction(id: string, data: Partial<FormVersion>) {
  try {
    await requireAdminUser();
    const version = await updateFormVersion(id, data);
    await syncEventRegistrationLink(formIdOf(version));
    return version;
  } catch (error) {
    console.error("Error updating form version:", error);
    throw error;
  }
}

export async function setActiveVersionAction(versionId: string) {
  try {
    await requireAdminUser();
    const version = await updateFormVersion(versionId, { is_active: true });
    await syncEventRegistrationLink(formIdOf(version));
    return version;
  } catch (error) {
    console.error("[setActiveVersionAction] Error setting active version:", error);
    throw error;
  }
}

// ===================== FORM RESPONSE ACTIONS =====================

export async function fetchAllFormResponsesAction(formVersionId: string) {
  try {
    await requireAdminUser();
    return await listFormResponses(formVersionId, { limit: -1 });
  } catch (error) {
    console.error("Error fetching all form responses:", error);
    throw error;
  }
}

/**
 * Ids of the companies that still have to fill in the company form, judged on
 * `formVersionId` -- the query the reminder dialog and the automatic reminders
 * use (listCompaniesMissingFormResponse()), so the responses page's
 * "incomplete" list shows exactly who they would mail. Empty for a version
 * that is not a company form linked to an event.
 */
export async function fetchCompanyIdsMissingFormResponseAction(formVersionId: string): Promise<string[]> {
  await requireAdminUser();
  const missing = await listCompaniesMissingFormResponse(formVersionId);
  return (missing ?? []).map((c) => c.id);
}

/** The responses page's completed / incomplete company counts; see getCompanyFormCompletionStats(). */
export async function fetchCompanyFormCompletionStatsAction(
  scope: { formId: string } | { versionId: string },
  statsVersionId: string
) {
  await requireAdminUser();
  const { getCompanyFormCompletionStats } = await import("@/lib/repos/forms");
  return getCompanyFormCompletionStats(scope, statsVersionId);
}

/** A form and its versions, for the responses page -- one round trip. */
export async function fetchFormWithVersionsAction(formId: string) {
  await requireAdminUser();
  const [form, versions] = await Promise.all([getFormById(formId), listFormVersions(formId)]);
  return { form, versions };
}

/**
 * One page of a form's responses -- across all versions, or for one version --
 * with the total and the first and latest submission. One round trip: the
 * responses page used to make four, and Next runs a client's server actions
 * one at a time.
 */
export async function fetchFormResponsesPageAction(
  scope: { formId: string } | { versionId: string },
  opts: { limit: number; page: number }
) {
  await requireAdminUser();
  const repo = await import("@/lib/repos/forms");
  const [responses, total, first, latest] =
    "formId" in scope
      ? await Promise.all([
          repo.listFormResponsesForAllVersions(scope.formId, opts),
          repo.getFormResponsesTotalCountForAllVersions(scope.formId).catch(() => 0),
          repo.getFirstFormResponseForAllVersions(scope.formId).catch(() => null),
          repo.getLatestFormResponseForAllVersions(scope.formId).catch(() => null),
        ])
      : await Promise.all([
          listFormResponses(scope.versionId, opts),
          repo.getFormResponsesTotalCount(scope.versionId).catch(() => 0),
          repo.getFirstFormResponse(scope.versionId).catch(() => null),
          repo.getLatestFormResponse(scope.versionId).catch(() => null),
        ]);
  return { responses, total, first, latest };
}

export async function fetchAllFormResponsesForAllVersionsAction(formId: string) {
  try {
    await requireAdminUser();
    const { listFormResponsesForAllVersions } = await import("@/lib/repos/forms");
    return await listFormResponsesForAllVersions(formId, { limit: -1 });
  } catch (error) {
    console.error("Error fetching all form responses for all versions:", error);
    throw error;
  }
}

export async function deleteFormResponseAction(id: string) {
  try {
    await requireAdminUser();
    return await deleteFormResponse(id);
  } catch (error) {
    console.error("Error deleting form response:", error);
    throw error;
  }
}

export async function updateFormResponseAction(
  id: string,
  data: {
    data?: Record<string, unknown>;
    submitter_first_name?: string;
    submitter_last_name?: string;
    submitter_email?: string;
  }
) {
  try {
    await requireAdminUser();
    const response = await updateFormResponse(id, data);
    // An admin may have swapped the CV in a CV-book response.
    const { markCVFilesPrivate } = await import("@/lib/repos/cv-book");
    await markCVFilesPrivate();
    return response;
  } catch (error) {
    console.error("Error updating form response:", error);
    throw error;
  }
}

export async function initializeAttendantUuidsAction(formId?: string) {
  try {
    await requireAdminUser();
    const { initializeAttendantUuids } = await import("@/lib/repos/forms");
    return await initializeAttendantUuids(formId);
  } catch (error) {
    console.error("Error initializing attendant UUIDs:", error);
    throw error;
  }
}

export async function archiveDuplicateFormResponsesAction(formId: string) {
  try {
    await requireAdminUser();
    const { archiveDuplicateResponsesForForm } = await import("@/lib/repos/forms");
    return await archiveDuplicateResponsesForForm(formId);
  } catch (error) {
    console.error("Error archiving duplicate form responses:", error);
    throw error;
  }
}

export async function submitFormResponseAction(data: {
  form_version_id: string;
  user_id?: string;
  data: Record<string, unknown>;
  attachments?: string[];
  company_id?: string;
  submitter_first_name?: string;
  submitter_last_name?: string;
  submitter_email?: string;
}) {
  try {
    const formVersion = await getFormVersionById(data.form_version_id);
    if (!formVersion) throw new Error("Form version not found");

    const versionMetadata = (formVersion as FormVersion & { metadata?: Record<string, unknown> })?.metadata;
    // An imported CV book's form only holds the CVs that came with it.
    if (versionMetadata?.[IMPORTED_CV_BOOK_METADATA_KEY]) throw new Error("This form is closed.");

    // Check if form requires login (event registration forms always require login) and verify student is authenticated
    const toBoolFlag = (v: unknown): boolean => {
      if (v === true) return true;
      if (v === false) return false;
      if (v === 1 || v === "1") return true;
      if (v === 0 || v === "0") return false;
      if (typeof v === "string") {
        const s = v.trim().toLowerCase();
        if (s === "true" || s === "yes" || s === "y") return true;
        if (s === "false" || s === "no" || s === "n" || s === "") return false;
      }
      return false;
    };

    const isEventRegistration = toBoolFlag(versionMetadata?.is_event_registration);
    const isCompanyForm = toBoolFlag(versionMetadata?.is_company_form);
    const sendCompanyFormEmail = toBoolFlag(versionMetadata?.send_company_form_email);
    const requiresLogin = toBoolFlag(versionMetadata?.requires_login) || isEventRegistration;
    if (requiresLogin) {
      try {
        const { getStudentFromCookies } = await import("@/lib/auth-student");
        const student = await getStudentFromCookies();
        if (!student) {
          throw new Error("This form requires you to be logged in. Please log in and try again.");
        }
        // Student is authenticated, we'll link them to the response below
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage.includes("requires you to be logged in")) {
          throw error;
        }
        console.error('[submitFormResponseAction] Error checking student authentication:', error);
        throw new Error("This form requires you to be logged in. Please log in and try again.");
      }
    }

    // Get student info if logged in (for linking to response and adding user info)
    let student = null;
    try {
      const { getStudentFromCookies } = await import("@/lib/auth-student");
      student = await getStudentFromCookies();
    } catch (error) {
      // Student not logged in - that's fine for forms that don't require login
      console.log('[submitFormResponseAction] Student not logged in (this is fine for non-exclusive forms)');
    }

    // Check max_entries limit before creating the response
    // Always check server-side using server client (works for both authenticated and public submissions)
    if (versionMetadata?.max_entries) {
      const maxEntries = versionMetadata.max_entries as number;
      try {
        const currentCount = await countFormVersionResponses(data.form_version_id);

        if (currentCount >= maxEntries) {
          throw new Error(`This form has reached its maximum capacity and is no longer accepting new submissions.`);
        }
      } catch (error) {
        // If it's the "form is full" error, re-throw it
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage.includes('maximum capacity')) {
          throw error;
        }

        // Check if this is an authentication error (401)
        const errorAny = error as any;
        const responseStatus = errorAny?.response?.status ?? errorAny?.status;
        const isAuthError = responseStatus === 401 ||
          errorMessage.includes('Invalid user credentials') ||
          errorMessage.includes('Unauthorized');

        if (isAuthError) {
          console.error('[submitFormResponseAction] Authentication error checking form capacity');
          throw new Error("Unable to verify form capacity due to authentication error. Please contact support if this persists.");
        } else {
          console.error("Error checking form capacity:", errorMessage);
          throw new Error("Unable to verify form capacity. Please try again or contact support.");
        }
      }
    }

    // Check deadline
    if (versionMetadata?.deadline) {
      const deadline = new Date(versionMetadata.deadline as string);
      const now = new Date();
      if (now > deadline) {
        const timeZone = process.env.EVENT_TIMEZONE || "Europe/Brussels";
        throw new Error(
          `This form's deadline has passed. The deadline was ${new Date(
            versionMetadata.deadline as string
          ).toLocaleString("en-US", { timeZone })}.`
        );
      }
    }

    let attendantUuid: string | undefined;

    // Extract company/submitter info from data if present (for company forms)
    // Do this before the try block so formData is available for email extraction later
    const { _company_id, _submitter_first_name, _submitter_last_name, _submitter_email, ...formData } = data.data;

    // URL answers (BR-71): store them with a scheme so the responses view and
    // exports get a working link, and refuse anything that is not an http(s)
    // link (javascript:, data:, ...). The client does the same; this is the
    // check a hand-made request cannot skip. The LinkedIn-profile shape stays
    // a client-side check, as it was.
    for (const field of formVersion.schema?.fields ?? []) {
      if (!isUrlFieldType(field.type) || !formData[field.name]) continue;
      const result = normalizeUrlAnswer(formData[field.name]);
      if (!result.ok) throw new Error(`${fieldDisplayLabel(field)}: ${result.error}`);
      formData[field.name] = result.value;
    }
    if (isCompanyForm) {
      const { getUserFromCookies } = await import("@/lib/auth-server");
      const user = await getUserFromCookies();
      if (!user?.company) {
        throw new Error("This company form requires you to be logged in.");
      }
      const requestedCompanyId = data.company_id || (_company_id as string | undefined);
      if (requestedCompanyId && requestedCompanyId !== user.company.id) {
        throw new Error("Unauthorized company form submission.");
      }
      data.company_id = user.company.id;
      data.user_id = user.id;
    } else {
      // Only company forms belong to a company; ignore one sent with any other.
      data.company_id = undefined;
    }

    // Check if this student already has a non-archived response for this form.
    // If so, we UPDATE the existing response instead of creating a new one to preserve the attendant_uuid.
    let existingResponseId: string | null = null;
    let existingAttendantUuid: string | null = null;
    if (student) {
      const formId = typeof formVersion.form_id === "string" ? formVersion.form_id : (formVersion.form_id as { id: string }).id;
      const { getStudentLatestFormResponseForForm, listFormVersionsForServer } = await import("@/lib/repos/forms");
      const { cvBookResponseWindowStart } = await import("@/lib/repos/cv-book");
      const allVersions = await listFormVersionsForServer(formId);
      const versionIds = allVersions.map((v) => v.id);
      if (versionIds.length > 0) {
        // A CV-book form starts a new response each academic year, so every
        // year's book gets its own CV (see cvBookResponseWindowStart).
        const since = await cvBookResponseWindowStart(formId);
        const existing = await getStudentLatestFormResponseForForm(student.id, versionIds, { since });
        if (existing) {
          existingResponseId = existing.id;
          existingAttendantUuid = existing.attendant_uuid ?? null;
        }
      }
    }

    const isUpdate = !!existingResponseId;

    // Only generate a new attendant UUID if creating a new response for an event registration form
    if (isEventRegistration && !isUpdate) {
      attendantUuid = crypto.randomUUID();
    } else if (isEventRegistration && isUpdate) {
      // Reuse the existing attendant UUID
      attendantUuid = existingAttendantUuid ?? undefined;
    }

    // True when this submission gave an existing registration its first scan
    // link: it then needs the ticket mail a new registration gets.
    let issuedAttendantUuid = false;

    let response: FormResponse | null = null;
    try {
      // Include student info in the form data if student is logged in
      const enhancedFormData = { ...formData };
      if (student) {
        if (isEventRegistration) {
          enhancedFormData._student_id = student.id;
          enhancedFormData._student_username = student.username;
          enhancedFormData._student_full_name = student.full_name || `${student.first_name || ''} ${student.last_name || ''}`.trim() || student.username;
          if (student.university) {
            enhancedFormData._student_university = student.university;
          }
          if (student.university_status) {
            enhancedFormData._student_university_status = student.university_status;
          }
          if (student.organization_status) {
            enhancedFormData._student_organization_status = student.organization_status;
          }
          if (student.in_workinggroup !== undefined) {
            enhancedFormData._student_in_workinggroup = student.in_workinggroup;
          }
        } else {
          enhancedFormData._student_id = student.id;
          enhancedFormData._student_username = student.username;
          enhancedFormData._student_email = student.email;
          enhancedFormData._student_full_name = student.full_name || `${student.first_name || ''} ${student.last_name || ''}`.trim() || student.username;
          if (student.university) {
            enhancedFormData._student_university = student.university;
          }
          if (student.university_status) {
            enhancedFormData._student_university_status = student.university_status;
          }
          if (student.organization_status) {
            enhancedFormData._student_organization_status = student.organization_status;
          }
          if (student.in_workinggroup !== undefined) {
            enhancedFormData._student_in_workinggroup = student.in_workinggroup;
          }
        }
      }

      if (isUpdate && existingResponseId) {
        const updateData: Record<string, unknown> = {
          form_version_id: data.form_version_id,
          data: enhancedFormData,
          ...(data.attachments ? { attachments: data.attachments } : {}),
          ...(data.company_id ? { company_id: data.company_id } : {}),
          ...(data.submitter_first_name || _submitter_first_name ? { submitter_first_name: (data.submitter_first_name || _submitter_first_name) as string } : {}),
          ...(data.submitter_last_name || _submitter_last_name ? { submitter_last_name: (data.submitter_last_name || _submitter_last_name) as string } : {}),
          ...(data.submitter_email || _submitter_email ? { submitter_email: (data.submitter_email || _submitter_email) as string } : {}),
        };
        response = await updateFormResponse(existingResponseId, updateData);
        // A registration sent before the form became an event registration has
        // no scan link, and re-registering lands here. Issue one now (never
        // replacing an existing one); the ticket mail below goes out with it.
        if (isEventRegistration && !attendantUuid) {
          const { ensureAttendantUuid } = await import("@/lib/repos/forms");
          const ensured = await ensureAttendantUuid(existingResponseId);
          attendantUuid = ensured.uuid ?? undefined;
          issuedAttendantUuid = ensured.issued;
        }
      } else {
        // Create a new response
        const responseData = {
          form_version_id: data.form_version_id,
          user_id: data.user_id,
          data: enhancedFormData,
          attachments: data.attachments,
          ...(attendantUuid ? { attendant_uuid: attendantUuid } : {}),
          ...(data.company_id ? { company_id: data.company_id } : {}),
          ...(data.submitter_first_name || _submitter_first_name ? { submitter_first_name: (data.submitter_first_name || _submitter_first_name) as string } : {}),
          ...(data.submitter_last_name || _submitter_last_name ? { submitter_last_name: (data.submitter_last_name || _submitter_last_name) as string } : {}),
          ...(data.submitter_email || _submitter_email ? { submitter_email: (data.submitter_email || _submitter_email) as string } : {}),
        };
        response = await createFormResponse(responseData);
      }
    } catch (error) {
      console.error('[submitFormResponseAction] Error saving form response:', error);
      throw error;
    }

    // A CV sent to a CV-book form must stop being public by UUID right away.
    try {
      const { markCVFilesPrivate } = await import("@/lib/repos/cv-book");
      const formId = typeof formVersion.form_id === "string" ? formVersion.form_id : (formVersion.form_id as { id: string }).id;
      await markCVFilesPrivate(formId);
    } catch (error) {
      console.error('[submitFormResponseAction] Error marking CV files private:', error);
    }

    // Find email field - check common field names (case-insensitive)
    const cleanFormData = formData || {};
    let emailValue: string | undefined;

    // For company forms, prefer submitter_email
    if (isCompanyForm && (data.submitter_email || _submitter_email)) {
      emailValue = (data.submitter_email || _submitter_email) as string;
    } else {
      // Try exact match first
      if (cleanFormData.email) {
        emailValue = cleanFormData.email as string;
      } else {
        // Try case-insensitive search
        const emailKey = Object.keys(cleanFormData).find(
          key => key.toLowerCase() === 'email'
        );
        if (emailKey) {
          emailValue = cleanFormData[emailKey] as string;
        }
      }
      // The field is prefilled with the account address and stays editable,
      // so what the student left in it is where they want the mail. Without
      // an email field, a signed-in student still gets it at their account.
      if (!emailValue?.trim() && !isCompanyForm && student?.email) {
        emailValue = student.email;
      }
    }

    // If this is an event registration form, send confirmation email (only for new submissions, not updates,
    // unless the update is what first gave the registration its scan link)
    if (response && emailValue && isEventRegistration && (!isUpdate || issuedAttendantUuid)) {
      // Get form name - prefer from loaded relation, otherwise fetch it using server client
      let formName: string;
      if (typeof formVersion.form_id !== 'string' && formVersion.form_id?.name) {
        // Form relation is already loaded in formVersion
        formName = formVersion.form_id.name;
      } else {
        // Need to fetch form separately using server client
        const formId = typeof formVersion.form_id === 'string' ? formVersion.form_id : formVersion.form_id.id;
        try {
          const form = await getFormById(formId);
          formName = form?.name || "Event";
        } catch (error) {
          console.warn("Could not get form details, using fallback name:", error);
          formName = 'Event'; // Last resort fallback
        }
      }

      // Sent after responding: sendEmail waits its turn in the in-process mail
      // queue (behind any bulk mailing) and retries -- the student should not.
      after(async () => {
        try {
          await sendEventConfirmationEmail({
            to: emailValue,
            firstname: (cleanFormData.firstname as string) || '',
            lastname: (cleanFormData.lastname as string) || '',
            formName: formName,
            subject: (versionMetadata?.event_email_subject as string | undefined) || `${formName} - Registration Confirmation`,
            content: (versionMetadata?.event_email_content as string | undefined) || 'Thank you for registering!',
            eventDate: versionMetadata?.event_date as string | undefined,
            eventEndDate: versionMetadata?.event_end_date as string | undefined,
            eventLocation: versionMetadata?.event_location as string | undefined,
            attendantUuid,
          });
          if (response?.id) {
            try {
              const existingData = (response as any).data || {};
              await updateFormResponse(String(response.id), {
                data: { ...existingData, _qr_email_sent_at: new Date().toISOString() },
              });
            } catch {
              // Non-critical: tracking update shouldn't affect anything
            }
          }
        } catch (emailError) {
          console.error("Error sending event confirmation email:", emailError);
          // Don't throw - email failure shouldn't prevent form submission
        }
      });
    }

    // EventSight integration (only for new registrations, fail silently like emails).
    // A registration without a scan link was never sent: it had no barcode yet.
    if (response && isEventRegistration && (!isUpdate || issuedAttendantUuid)) {
      // An outside HTTP call; made after responding so it can't slow the form.
      after(async () => {
        try {
          const { sendEventSightSubscription } = await import("@/lib/eventsight");
          await sendEventSightSubscription(versionMetadata?.event_id as string | undefined, {
            formData: cleanFormData,
            attendantUuid,
            student,
          });
        } catch (eventsightError) {
          console.error("Error sending EventSight subscription:", eventsightError);
        }
      });
    }

    // If this is a company form, send confirmation email (if enabled, only for new submissions)
    if (response && emailValue && isCompanyForm && sendCompanyFormEmail && !isUpdate) {
      // Companies receive this mail, so it names the form by its display name.
      let formName: string;
      if (typeof formVersion.form_id !== 'string' && formVersion.form_id?.name) {
        formName = formDisplayName(formVersion.form_id, versionMetadata);
      } else {
        const formId = typeof formVersion.form_id === 'string' ? formVersion.form_id : formVersion.form_id.id;
        try {
          const form = await getFormById(formId);
          formName = form ? formDisplayName(form, versionMetadata) : "Form";
        } catch (error) {
          console.warn("Could not get form details, using fallback name:", error);
          formName = 'Form';
        }
      }

      // Get company name
      let companyName = 'Your Company';
      // The submitter's own company, set above -- not the _company_id field the browser sent.
      if (data.company_id) {
        try {
          const company = await getCompanyById(data.company_id);
          if (company?.name) {
            companyName = company.name;
          }
        } catch (error) {
          console.warn("Could not get company name:", error);
        }
      }

      // Get user info if available
      const { getUserFromCookies } = await import("@/lib/auth-server");
      const user = await getUserFromCookies();

      // Sent after responding, like the event confirmation above.
      after(async () => {
        try {
          await sendCompanyFormConfirmationEmail({
            to: emailValue,
            submitterFirstName: (data.submitter_first_name || _submitter_first_name || (user?.name ? user.name.split(/\s+/)[0] : '')) as string,
            submitterLastName: (data.submitter_last_name || _submitter_last_name || (user?.name ? user.name.split(/\s+/).slice(1).join(' ') : '')) as string,
            formName: formName,
            subject: (versionMetadata?.company_form_email_subject as string | undefined) || `${formName} - Submission Confirmation`,
            content: (versionMetadata?.company_form_email_content as string | undefined) || 'Thank you for your submission!',
            companyName,
          });
        } catch (emailError) {
          console.error("Error sending company form confirmation email:", emailError);
          // Don't throw - email failure shouldn't prevent form submission
        }
      });
    }

    return response;
  } catch (error) {
    console.error("Error submitting form response:", error);
    if (isSessionTokenExpiredError(error)) {
      throw new Error(FORM_SUBMIT_SESSION_TIMEOUT_MESSAGE);
    }
    throw error;
  }
}

export async function fetchLatestCompanyFormResponseAction(formId: string, formVersionId: string, companyId: string) {
  try {
    const { getUserFromCookies } = await import("@/lib/auth-server");
    const user = await getUserFromCookies();
    if (!user?.company || user.company.id !== companyId) return null;
    const { getLatestCompanyFormResponse, getLatestCompanyFormResponseForForm } = await import("@/lib/repos/forms");

    // First try to find a response for the specific version (covers current active version)
    const byVersion = await getLatestCompanyFormResponse(formVersionId, companyId);
    if (byVersion) {
      return byVersion;
    }

    // Fallback: look across all versions of this form (covers responses submitted on older versions)
    if (formId) {
      return await getLatestCompanyFormResponseForForm(formId, companyId);
    }

    return null;
  } catch (error) {
    console.error("[fetchLatestCompanyFormResponseAction] Error fetching latest company form response:", error);
    return null;
  }
}

async function sendCompanyFormConfirmationEmail({
  to,
  submitterFirstName,
  submitterLastName,
  formName,
  subject,
  content,
  companyName,
}: {
  to: string;
  submitterFirstName: string;
  submitterLastName: string;
  formName: string;
  subject: string;
  content: string;
  companyName: string;
}) {
  try {
    const { sendEmail } = await import("@/lib/email");
    const { generateCompanyFormConfirmationEmailHtml } = await import("@/lib/email-templates");

    // Combine first and last name for display
    const submitterFullName = [submitterFirstName, submitterLastName].filter(Boolean).join(' ') || 'Guest';

    // Replace placeholders in email content
    let personalizedContent = content
      .replace(/{submitter_name}/g, submitterFullName)
      .replace(/{submitter_first_name}/g, submitterFirstName || 'Guest')
      .replace(/{submitter_last_name}/g, submitterLastName || '')
      .replace(/{form_name}/g, formName)
      .replace(/{company_name}/g, companyName || 'Your Company');

    // Only convert newlines if content doesn't appear to be HTML
    if (!personalizedContent.includes('<') || !personalizedContent.includes('>')) {
      personalizedContent = personalizedContent.replace(/\n/g, '<br>');
    }

    const emailHtml = generateCompanyFormConfirmationEmailHtml({
      subject,
      submitterName: submitterFullName,
      personalizedContent,
      formName,
      companyName: companyName || 'Your Company',
    });

    await sendEmail({
      to,
      subject,
      html: emailHtml,
    });
  } catch (error) {
    console.error("Error sending company form confirmation email:", error);
    // Don't throw - email failure shouldn't prevent form submission
  }
}

async function sendEventConfirmationEmail({
  to,
  firstname,
  lastname,
  formName,
  subject,
  content,
  eventDate,
  eventEndDate,
  eventLocation,
  attendantUuid,
}: {
  to: string;
  firstname: string;
  lastname: string;
  formName: string;
  subject: string;
  content: string;
  eventDate?: string;
  eventEndDate?: string;
  eventLocation?: string;
  attendantUuid?: string;
}) {
  try {
    const { sendEmail } = await import("@/lib/email");
    const { generateEventConfirmationEmailHtml } = await import("@/lib/email-templates");

    const fullName = `${firstname} ${lastname}`.trim() || 'Guest';

    // Replace placeholders in email content
    // If content is already HTML (from TipTap), just replace placeholders
    // Otherwise, convert newlines to <br>
    let personalizedContent = content
      .replace(/{firstname}/g, firstname || 'Guest')
      .replace(/{lastname}/g, lastname || '');

    // Only convert newlines if content doesn't appear to be HTML
    if (!personalizedContent.includes('<') || !personalizedContent.includes('>')) {
      personalizedContent = personalizedContent.replace(/\n/g, '<br>');
    }

    const formDomain = process.env.NEXT_PUBLIC_FORM_DOMAIN || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const attendantLink = attendantUuid ? `${formDomain}/attendant/${attendantUuid}` : undefined;

    const emailHtml = generateEventConfirmationEmailHtml({
      subject,
      fullName,
      personalizedContent,
      eventDate: eventDate || undefined,
      eventEndDate: eventEndDate || undefined,
      eventLocation: eventLocation || undefined,
      formName,
      attendantLink,
    });

    await sendEmail({
      to,
      subject,
      html: emailHtml,
    });
  } catch (error) {
    console.error("Error sending event confirmation email:", error);
    // Don't throw - email failure shouldn't prevent form submission
  }
}
// ===================== PUBLIC FORM ACTIONS =====================

export async function fetchCompanyFormsForEventAction(
  eventId: string,
  companyOptionIds: string[],
  requireOptionAssignment = false
) {
  try {
    const { getCompanyFormsForEvent } = await import("@/lib/repos/forms");
    return await getCompanyFormsForEvent(eventId, companyOptionIds, 2, requireOptionAssignment);
  } catch (error) {
    console.error("[fetchCompanyFormsForEventAction] Error fetching company forms:", error);
    // Return empty array instead of throwing to prevent UI crashes
    return [];
  }
}

export async function fetchCompanyIdsMatchingFormFieldOptionAction(
  formVersionId: string,
  fieldName: string,
  optionValue: string
) {
  await requireAdminUser();
  try {
    const { getCompanyIdsMatchingFormFieldOption } = await import("@/lib/repos/forms");
    return await getCompanyIdsMatchingFormFieldOption(formVersionId, fieldName, optionValue);
  } catch (error) {
    console.error("[fetchCompanyIdsMatchingFormFieldOptionAction] Error:", error);
    return [];
  }
}

export async function fetchCompanyFormFieldValuesAction(formVersionId: string, fieldName: string) {
  await requireAdminUser();
  try {
    const { getCompanyFormFieldValues } = await import("@/lib/repos/forms");
    return await getCompanyFormFieldValues(formVersionId, fieldName);
  } catch (error) {
    console.error("[fetchCompanyFormFieldValuesAction] Error:", error);
    return {};
  }
}

export async function fetchCompanyFormBySlugAndEventAction(eventId: string, slug: string) {
  try {
    const { getCompanyFormBySlugAndEvent } = await import("@/lib/repos/forms");
    return await getCompanyFormBySlugAndEvent(eventId, slug);
  } catch (error) {
    console.error("[fetchCompanyFormBySlugAndEventAction] Error fetching company form:", error);
    return null;
  }
}

/** Batch check form completion with compulsory support. For compulsory forms, company must complete this version or newer. */
export async function checkCompanyFormCompletionBatchWithCompulsoryAction(
  companyIds: string[],
  forms: Array<{ formId: string; formVersionId: string; versionNumber?: number; isCompulsory?: boolean }>
): Promise<Map<string, Set<string>>> {
  // Admins see every company's completion; a company user only their own.
  const user = await getUserFromCookies();
  if (!user) return new Map();
  const allowedIds = user.admin ? companyIds : companyIds.filter((id) => id === user.company?.id);
  if (allowedIds.length === 0) return new Map();
  try {
    const { checkCompanyFormCompletionBatchWithCompulsory } = await import("@/lib/repos/forms");
    return await checkCompanyFormCompletionBatchWithCompulsory(allowedIds, forms);
  } catch (error) {
    console.error("[checkCompanyFormCompletionBatchWithCompulsoryAction] Error:", error);
    return new Map();
  }
}

/**
 * Event-registration answers of the students matched to a company, for the
 * company's matching page. The student ids from the browser are only a
 * request: the company's matching response decides which students it may see
 * (getCompanyMatchingResponseForCompanyViewAction checks the session, the
 * company and whether matches are visible), so a rep cannot read other
 * students' answers by sending other ids.
 */
export async function getStudentFormResponseDataForEventAction(
  eventId: string,
  studentIds: string[],
  context: { companyId: string; matchingSoftwareId: string }
) {
  try {
    const { getCompanyMatchingResponseForCompanyViewAction } = await import("@/app/actions/matching-software");
    const response = await getCompanyMatchingResponseForCompanyViewAction(context.companyId, context.matchingSoftwareId);
    const rawStudents = (response as { students?: unknown } | null)?.students;
    const visible = new Set(
      (Array.isArray(rawStudents) ? rawStudents : [])
        .map((s) => (typeof s === "string" || typeof s === "number" ? String(s) : s && typeof s === "object" && "id" in s ? String((s as { id: unknown }).id) : null))
        .filter((id): id is string => !!id)
    );
    const allowedIds = studentIds.map(String).filter((id) => visible.has(id));
    if (allowedIds.length === 0) return new Map();
    const { getStudentFormResponseDataForEvent } = await import("@/lib/repos/forms");
    return await getStudentFormResponseDataForEvent(eventId, allowedIds);
  } catch (error) {
    console.error("[getStudentFormResponseDataForEventAction] Error:", error);
    return new Map();
  }
}

export async function fetchPublicFormBySlugAction(slug: string) {
  try {
    // Use dedicated public form fetcher that always uses public client
    const form = await getPublicFormBySlug(slug);

    if (!form) {
      return null;
    }

    // Check if form is disabled
    if (form.is_active === false) {
      return null;
    }

    // Get the active version
    const activeVersion = form.form_versions?.find((v) => v.is_active);

    if (!activeVersion) {
      return null;
    }

    const versionMetadata = (activeVersion as FormVersion & { metadata?: Record<string, unknown> })?.metadata;

    // Check if form requires login (event registration forms always require login) and if student is authenticated
    let requiresLogin = false;
    let isAuthenticated = false;
    let studentEmail: string | undefined = undefined;
    let studentId: string | undefined = undefined;
    // For prefilling master-degrees / study-year fields; set whenever a student is signed in.
    let prefillStudent: Student | undefined = undefined;
    const toBoolFlag = (v: unknown): boolean => {
      if (v === true) return true;
      if (v === false) return false;
      if (v === 1 || v === "1") return true;
      if (v === 0 || v === "0") return false;
      if (typeof v === "string") {
        const s = v.trim().toLowerCase();
        if (s === "true" || s === "yes" || s === "y") return true;
        if (s === "false" || s === "no" || s === "n" || s === "") return false;
      }
      return false;
    };

    const isEventRegistration = toBoolFlag(versionMetadata?.is_event_registration);
    if (toBoolFlag(versionMetadata?.requires_login) || isEventRegistration) {
      requiresLogin = true;
      try {
        const { getStudentFromCookies } = await import("@/lib/auth-student");
        const student = await getStudentFromCookies();
        isAuthenticated = !!student;
        if (student?.email) studentEmail = student.email;
        if (student?.id) studentId = student.id;
        if (student) prefillStudent = student;
      } catch (error) {
        console.error('[fetchPublicFormBySlugAction] Error checking student authentication:', error);
        isAuthenticated = false;
      }
    } else {
      // Still check for student (e.g. prerequisite form from matching software) to support version-upgrade flow
      try {
        const { getStudentFromCookies } = await import("@/lib/auth-student");
        const student = await getStudentFromCookies();
        if (student?.id) studentId = student.id;
        if (student) prefillStudent = student;
      } catch {
        // Ignore
      }
    }

    // Starting answers for study fields: master degrees from what the student
    // studies (their own choice, or the masters linked to their vtk.be
    // programme in /admin/masters), study year straight from their account.
    let studyPrefill: Record<string, string | string[]> = {};
    const versionFields = activeVersion.schema?.fields ?? [];
    const STUDY_FIELD_TYPES = ["master-degrees", "study-year", "study-programme"];
    if (prefillStudent && versionFields.some((f) => STUDY_FIELD_TYPES.includes(f.type))) {
      try {
        const needsMasters = versionFields.some((f) => f.type === "master-degrees");
        const study = needsMasters ? await loadStudentStudy(prefillStudent) : null;
        studyPrefill = studyPrefillForFields(
          versionFields,
          {
            study_programmes: prefillStudent.study_programmes,
            study_years: prefillStudent.study_years,
            master_ids: study?.ids.masterIds ?? [],
            faculty_ids: study?.ids.facultyIds ?? [],
          },
          (study?.faculties ?? []) as unknown as PrefillFaculty[],
        );
      } catch (error) {
        // A failed prefill must not stop the form from loading; the student just picks.
        console.error('[fetchPublicFormBySlugAction] Error computing study prefill:', error);
      }
    }

    // The options of its master-degrees questions travel with the form (BR-69).
    let masterDegrees: MasterDegreeChoices | null = null;
    if (hasMasterDegreesField(versionFields)) {
      try {
        masterDegrees = await loadMasterDegreeChoices();
      } catch (error) {
        // The question then offers nothing but still shows a saved answer.
        console.error('[fetchPublicFormBySlugAction] Error loading master degrees:', error);
      }
    }

    // If student is logged in, fetch their existing response (any version) for prefill/version-upgrade
    let existingResponse: { id: string; form_version_id: string; data: Record<string, unknown>; attendant_uuid?: string } | null = null;
    if (studentId) {
      try {
        const { getStudentLatestFormResponseForForm } = await import("@/lib/repos/forms");
        const { cvBookResponseWindowStart } = await import("@/lib/repos/cv-book");
        let versionIds = form.form_versions?.map((v: { id: string }) => v.id) ?? [];
        if (versionIds.length === 0 && form.id) {
          const versions = await listFormVersions(form.id);
          versionIds = versions.map((v) => v.id);
        }
        if (versionIds.length > 0) {
          // Same window as the submit: last year's CV is not this year's to edit.
          const since = form.id ? await cvBookResponseWindowStart(form.id) : null;
          const resp = await getStudentLatestFormResponseForForm(studentId, versionIds, { since });
          if (resp) {
            existingResponse = { id: resp.id, form_version_id: resp.form_version_id, data: resp.data ?? {}, attendant_uuid: resp.attendant_uuid };
          }
        }
      } catch (error) {
        console.error('[fetchPublicFormBySlugAction] Error fetching existing response:', error);
      }
    }

    // Check if form is full using server client (works for both authenticated and public access)
    let isFull = false;
    if (versionMetadata?.max_entries) {
      try {
        const currentCount = await countFormVersionResponses(activeVersion.id);
        const maxEntries = versionMetadata.max_entries as number;
        isFull = currentCount >= maxEntries;
      } catch (error) {
        // If we can't check, log but don't block form loading
        // The submission action will also check and block if needed
        const errorMessage = error instanceof Error ? error.message : String(error);
        const errorAny = error as any;
        const responseStatus = errorAny?.response?.status ?? errorAny?.status;
        const isAuthError = responseStatus === 401 ||
          errorMessage.includes('Invalid user credentials') ||
          errorMessage.includes('Unauthorized');

        if (isAuthError) {
          console.error('[fetchPublicFormBySlugAction] Authentication error checking form capacity');
        } else {
          console.error('[fetchPublicFormBySlugAction] Could not check form capacity:', errorMessage);
        }
        // Don't set isFull to true on error - let the form load and handle capacity check on submission
      }
    }

    return {
      id: form.id,
      name: form.name,
      slug: form.slug,
      description: form.description,
      metadata: versionMetadata, // Get metadata from active version
      activeVersion: {
        id: activeVersion.id,
        version_number: activeVersion.version_number,
        schema: activeVersion.schema,
      },
      isFull, // Indicates if form has reached max capacity
      requiresLogin, // Indicates if form requires login
      isAuthenticated, // Indicates if user is authenticated (only relevant if requiresLogin is true)
      studentEmail, // Student email if authenticated (for pre-filling form fields)
      studyPrefill, // Starting answers for study fields, keyed by field name (empty unless a student is signed in)
      existingResponse, // Student's latest response (any version) - for version-upgrade flow
      masterDegrees, // Options of the master-degrees questions; null when the form has none
    };
  } catch (error) {
    // Log detailed error for debugging
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error('[fetchPublicFormBySlugAction] Error fetching public form:', {
      slug,
      error: errorMessage,
    });
    return null;
  }
}
