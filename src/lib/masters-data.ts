import "server-only";

import { fetchMastersAction } from "@/app/actions/features";
import { listFaculties } from "@/lib/repos/features";
import { getCachedOurStudents, setCachedOurStudents } from "@/lib/our-students-cache";
import {
  normalizeFaculties,
  toMasterDegreeChoices,
  type MasterDegreeChoices,
} from "@/lib/utils/master-degree-options";
import type { FormField, Master } from "@/lib/schema";

/**
 * Every master, through the our-students cache (dropped when masters change).
 * /our-students renders it on the server; /api/masters serves it.
 */
export async function loadPublicMasters(): Promise<Master[]> {
  const cached = getCachedOurStudents() as Master[] | null;
  if (cached) return cached;
  const masters = (await fetchMastersAction()) as Master[];
  setCachedOurStudents(masters);
  return masters;
}

/** Whether any of these fields is a master-degrees question. */
export function hasMasterDegreesField(fields: FormField[] | null | undefined): boolean {
  return (fields ?? []).some((f) => f.type === "master-degrees");
}

/**
 * The options of every master-degrees question, loaded on the server and sent
 * with the form, so the question renders with its options instead of fetching
 * /api/masters and /api/faculties after hydrating (BR-69).
 */
export async function loadMasterDegreeChoices(): Promise<MasterDegreeChoices> {
  const [masters, faculties] = await Promise.all([
    loadPublicMasters(),
    listFaculties({ limit: 100, sort: "name" }),
  ]);
  return toMasterDegreeChoices(masters, normalizeFaculties(faculties ?? []));
}
