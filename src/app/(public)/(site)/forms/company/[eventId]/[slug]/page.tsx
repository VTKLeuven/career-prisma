import { getUserFromCookies } from "@/lib/auth-server";
import { getEventName } from "@/lib/repos/event";
import { listCompanyChoicesForEvent } from "@/lib/repos/company";
import { hasMasterDegreesField, loadMasterDegreeChoices } from "@/lib/masters-data";
import type { MasterDegreeChoices } from "@/lib/utils/master-degree-options";
import {
  getCompanyFormBySlugAndEvent,
  getLatestCompanyFormResponse,
  getLatestCompanyFormResponseForForm,
} from "@/lib/repos/forms";
import {
  CompanyFormClient,
  type CompanyChoice,
  type CompanyForm,
  type CompanyFormExistingResponse,
  type CompanyFormRep,
} from "./company-form-client";

/** Directus may have stored a response's JSON as a string; the form always wants an object. */
function responseData(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

/**
 * A company form, loaded here in one go: the event, the form, and either the
 * signed-in rep with their company's latest answer or, for anyone else, the
 * companies of the event to pick from. See CompanyFormClient for what the
 * browser used to fetch instead.
 */
export default async function CompanyFormPage({ params }: { params: Promise<{ eventId: string; slug: string }> }) {
  const { eventId, slug } = await params;

  // The event is looked up without the public published-only rule, on
  // purpose: companies fill in their intake form for an edition long before
  // its page goes live, and the form is reached by event id, not by browsing.
  // An id that is not a uuid makes Postgres reject the lookup; that is a
  // missing event too.
  const [user, eventName, rawForm] = await Promise.all([
    getUserFromCookies(),
    getEventName(eventId).catch(() => null),
    getCompanyFormBySlugAndEvent(eventId, slug),
  ]);

  const form: CompanyForm | null = rawForm
    ? ({
        ...rawForm,
        id: String(rawForm.id),
        slug: rawForm.slug ?? slug,
        description: rawForm.description ?? undefined,
        activeVersion: { ...rawForm.activeVersion, id: String(rawForm.activeVersion.id) },
      } as CompanyForm)
    : null;

  // Signed in as a company rep: the form is filled in for their company.
  const repCompany = user?.company && typeof user.company === "object" ? user.company : null;
  const rep: CompanyFormRep | null =
    user && repCompany
      ? { company: { id: repCompany.id, name: repCompany.name ?? "" }, name: user.name || user.email, email: user.email }
      : null;

  let existingResponse: CompanyFormExistingResponse | null = null;
  let companies: CompanyChoice[] = [];
  if (form && eventName) {
    if (rep) {
      // The answer to the active version, else the latest to any version.
      const latest =
        (await getLatestCompanyFormResponse(form.activeVersion.id, rep.company.id)) ??
        (await getLatestCompanyFormResponseForForm(form.id, rep.company.id));
      if (latest) {
        existingResponse = {
          data: responseData(latest.data),
          submitter_first_name: latest.submitter_first_name ?? null,
          submitter_last_name: latest.submitter_last_name ?? null,
          submitter_email: latest.submitter_email ?? null,
        };
      }
    } else {
      const optionIds = (form.metadata?.option_ids ?? []).map((id) => String(id));
      companies = await listCompanyChoicesForEvent(eventId, optionIds);
    }
  }

  // The options of its master-degrees questions come with the page, so the
  // question never fetches them itself (BR-69).
  let masterDegrees: MasterDegreeChoices | null = null;
  if (form && hasMasterDegreesField(form.activeVersion.schema?.fields)) {
    masterDegrees = await loadMasterDegreeChoices().catch((error) => {
      // The question then offers nothing but still shows a saved answer.
      console.error("[CompanyFormPage] Error loading master degrees:", error);
      return null;
    });
  }

  return (
    <CompanyFormClient
      eventId={eventId}
      slug={slug}
      eventName={eventName}
      form={form}
      rep={rep}
      existingResponse={existingResponse}
      companies={companies}
      masterDegrees={masterDegrees}
    />
  );
}
