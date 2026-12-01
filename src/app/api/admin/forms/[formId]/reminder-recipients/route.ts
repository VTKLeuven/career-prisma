import { NextRequest, NextResponse } from "next/server";
import { getUserFromCookies } from "@/lib/auth-server";
import { listCompaniesWithRepresentatives, primaryContactOf } from "@/lib/repos/company";
import { getFormById, listCompaniesMissingFormResponse } from "@/lib/repos/forms";

/**
 * The companies a manual reminder for this form goes to, with their
 * representatives. Which companies is decided here, by
 * listCompaniesMissingFormResponse() -- the same query the automatic
 * reminders (/api/cron/form-reminders) use -- judged on `formVersionId`, or on
 * the form's active version when none is sent. It used to take the company
 * ids the browser had worked out, which let the manual and automatic
 * reminders disagree about who has not filled the form in.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ formId: string }> }
) {
  try {
    // Check authentication
    const user = await getUserFromCookies();
    if (!user?.admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { formId } = await params;
    const body = await request.json().catch(() => ({}));
    const requestedVersionId = body?.formVersionId != null ? String(body.formVersionId) : null;

    const form = await getFormById(formId);
    if (!form) {
      return NextResponse.json({ error: "Form not found" }, { status: 404 });
    }
    // Version ids are integers in the row despite the string type, so compare as strings.
    const activeVersionId = form.form_versions?.find((v) => v.is_active)?.id;
    const versionId = requestedVersionId ?? (activeVersionId != null ? String(activeVersionId) : null);
    if (!versionId || !form.form_versions?.some((v) => String(v.id) === versionId)) {
      return NextResponse.json(
        { error: "Missing or unknown formVersionId for this form" },
        { status: 400 }
      );
    }

    const missing = await listCompaniesMissingFormResponse(versionId);
    const companies = await listCompaniesWithRepresentatives((missing ?? []).map((c) => c.id));

    // Format recipients. A company with a primary contact is reminded through
    // that one person (BR-66); otherwise every representative is listed, as
    // before.
    const recipients = companies.map((company) => {
      const primary = primaryContactOf(company, company.users);
      return {
        companyId: company.id,
        companyName: company.name,
        representatives: (primary ? [primary] : company.users).map((rep) => ({
          id: rep.id,
          email: rep.email || null,
          firstName: rep.first_name || "",
          lastName: rep.last_name || "",
          selected: true, // Default to selected
        })),
      };
    });

    return NextResponse.json({
      success: true,
      recipients,
    });
  } catch (error) {
    console.error("Error in reminder-recipients route:", error);
    return NextResponse.json(
      {
        error: "Failed to load recipients",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
