import { getUserFromCookies } from "@/lib/auth-server";
import { fetchFormsAction } from "@/app/actions/forms";
import { AdminFormsClient, type FormRow } from "./forms-client";

/**
 * Opens with the form list loaded here. The client page used to render an
 * empty table and fetch the list with a server action after hydrating.
 */
export default async function AdminFormsPage() {
  const user = await getUserFromCookies();
  if (!user?.admin) return <p>NO ACCESS</p>;

  const forms = (await fetchFormsAction().catch(() => [])) as FormRow[];
  return <AdminFormsClient initialForms={forms} />;
}
