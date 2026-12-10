import { loadMasterDegreeChoices } from "@/lib/masters-data";
import { CompanyFormClient } from "./company-form-client";

/**
 * /forms/company/<event>/<slug>: a company form. The form itself is still
 * loaded by the client (it depends on the signed-in company's options); the
 * options of its master-degrees questions come from here, rendered with the
 * page, so the question never fetches them itself (BR-69). They are loaded
 * whether or not the form has such a question: masters are cached, and
 * finding out would mean loading the form twice.
 */
export default async function CompanyFormPage() {
  const masterDegrees = await loadMasterDegreeChoices().catch((error) => {
    // The question then offers nothing but still shows a saved answer.
    console.error("[CompanyFormPage] Error loading master degrees:", error);
    return null;
  });
  return <CompanyFormClient masterDegrees={masterDegrees} />;
}
