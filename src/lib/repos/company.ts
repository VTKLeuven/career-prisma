// lib/repos/company.ts
import "server-only";

import { prisma } from "@/lib/prisma";
import { COMPANY_CARD_SELECT, COMPANY_INCLUDE, shapeCompany, shapeCompanyCard } from "@/lib/repos/_shape";
import type { Company, CompanyCard } from "@/lib/schema";
import { resolveAcademicYearId } from "@/lib/repos/academic-year";
import { invalidateCompanyPageCache } from "@/lib/company-page-cache";
import { sanitizeRichText } from "@/lib/sanitize-html";

/** Minimal company shape for vacancy cards / public listing. */
export type CompanyBasicForVacancy = Pick<Company, "id" | "name" | "logo" | "website">;

/** id + name for company dropdowns. */
export async function listCompaniesBasic(): Promise<{ id: string; name: string | null }[]> {
  try {
    return await prisma.company.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  } catch (error) {
    console.error("[listCompaniesBasic]", error);
    return [];
  }
}

export async function listCompanies(opts?: {
  search?: string;
  limit?: number;
  page?: number;        // 1-based
  sort?: string;        // e.g. "-date_created" or "name"
  usePublic?: boolean;  // retained for compatibility; no longer meaningful
  useServerClient?: boolean;
}) {
  try {
    const { search, limit = 25, page = 1, sort = "name" } = opts ?? {};

    // Directus sort syntax: a leading "-" means descending.
    const desc = sort.startsWith("-");
    const sortField = desc ? sort.slice(1) : sort;

    const rows = await prisma.company.findMany({
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { short_description: { contains: search, mode: "insensitive" } },
              { location: { contains: search, mode: "insensitive" } },
            ],
          }
        : undefined,
      include: COMPANY_INCLUDE,
      orderBy: { [sortField]: desc ? "desc" : "asc" },
      take: limit,
      skip: (page - 1) * limit,
    });

    return rows.map(shapeCompany) as Company[];
  } catch (error) {
    console.error("[listCompanies]", error);
    return null;
  }
}

export async function getCompanyById(
  id: string,
  _usePublic = false,
  _retries = 2,
  _useServerClient = false
) {
  try {
    const row = await prisma.company.findUnique({
      where: { id },
      include: COMPANY_INCLUDE,
    });
    return shapeCompany(row) as Company | null;
  } catch (error) {
    console.error(`[getCompanyById] Error fetching company ${id}:`, error);
    return null;
  }
}

export async function createCompany(payload: Partial<Company>) {
  const row = await prisma.company.create({
    data: toCompanyWrite(payload),
    include: COMPANY_INCLUDE,
  });
  invalidateCompanyPageCache();
  return shapeCompany(row) as Company;
}

export async function updateCompany(id: string, payload: Partial<Company>) {
  const masterIds = categoryMasterIds(payload.category);
  const row = await prisma.$transaction(async (tx) => {
    // `category` is the company's masters (company_master). It used to be
    // dropped here like the other relations, so the masters a company picked
    // on its information page looked saved and were gone on the next load.
    if (masterIds) {
      await tx.companyMaster.deleteMany({ where: { company_id: id } });
      if (masterIds.length > 0) {
        await tx.companyMaster.createMany({
          data: masterIds.map((master_id) => ({ company_id: id, master_id })),
        });
      }
    }
    return tx.company.update({
      where: { id },
      data: { ...toCompanyWrite(payload), date_updated: new Date() },
      include: COMPANY_INCLUDE,
    });
  });
  invalidateCompanyPageCache();
  return shapeCompany(row) as Company;
}

/**
 * Master ids from a legacy `category` payload -- `[{ master_id }]` junction
 * rows (as the settings pages send), master objects, or bare ids. Undefined
 * when the payload does not touch `category`, so other edits leave the
 * masters alone.
 */
function categoryMasterIds(category: unknown): number[] | undefined {
  if (!Array.isArray(category)) return undefined;
  const ids = category.map((item) => {
    const ref = item && typeof item === "object" && "master_id" in item ? (item as { master_id: unknown }).master_id : item;
    const id = ref && typeof ref === "object" && "id" in ref ? (ref as { id: unknown }).id : ref;
    return Number(id);
  });
  return [...new Set(ids.filter((id) => Number.isSafeInteger(id)))];
}

/**
 * Translates the legacy write shape into Prisma columns. Callers still pass
 * `logo` / `page_image` / `salesperson` as bare ids, which are now `*_id`
 * columns. Relational fields (representatives, category, options) are managed
 * through their own repos and are ignored here.
 */
function toCompanyWrite(payload: Partial<Company>): Record<string, unknown> {
  const {
    logo,
    page_image,
    salesperson,
    representatives: _representatives,
    category: _category,
    options: _options,
    id: _id,
    // Only setPrimaryContact() may write this: it checks the user belongs to
    // the company. Forms that save a whole loaded company would otherwise
    // write back whatever primary contact they loaded.
    primary_contact_id: _primaryContactId,
    ...rest
  } = payload as Record<string, any>;

  return {
    ...rest,
    // Representatives write these and public pages render them as HTML.
    ...(typeof rest.short_description === "string" ? { short_description: sanitizeRichText(rest.short_description) } : {}),
    ...(typeof rest.long_description === "string" ? { long_description: sanitizeRichText(rest.long_description) } : {}),
    ...(logo !== undefined ? { logo_id: logo || null } : {}),
    ...(page_image !== undefined ? { page_image: page_image || null } : {}),
    ...(salesperson !== undefined
      ? {
          salesperson_id:
            salesperson && typeof salesperson === "object"
              ? salesperson.id
              : salesperson || null,
        }
      : {}),
  };
}

/**
 * Companies registered for an event: those holding an option linked to it.
 *
 * Directus could not express this, so the previous implementation fetched every
 * company with five levels of nested expansion and filtered in JavaScript. The
 * relation is a plain join, so the database can answer it directly.
 */
/**
 * Companies that bought an option for this event, in the event's academic
 * year. Also what lib/repos/forms.ts counts as "a company of the event" for
 * form reminders, so the two lists cannot disagree.
 */
export async function attendingCompaniesWhere(eventId: string) {
  const event = await prisma.careerEvent.findUnique({
    where: { id: eventId },
    select: { academic_year_id: true },
  });
  const academicYearId = event?.academic_year_id ?? await resolveAcademicYearId();
  return {
    companyCareerEventOptions: {
      some: {
        academic_year_id: academicYearId,
        status: "sold",
        careerEventOption: {
          careerEventOptionEvents: { some: { career_event_id: eventId } },
        },
      },
    },
  };
}

export async function getCompaniesForEvent(eventId: string, _usePublic = false) {
  try {
    const rows = await prisma.company.findMany({
      where: await attendingCompaniesWhere(eventId),
      include: COMPANY_INCLUDE,
      orderBy: { name: "asc" },
    });

    return rows.map(shapeCompany) as Company[];
  } catch (error) {
    console.error("[getCompaniesForEvent] Error fetching companies for event:", error);
    return [];
  }
}

/**
 * The company picker on a company form (/forms/company/<event>/<slug>) for a
 * visitor who is not signed in as a rep: the companies getCompaniesForEvent()
 * returns, by id and name only, and whether each holds one of the form's
 * `optionIds` this event's year (true for all when it names none). The page
 * used to download every company with the full COMPANY_INCLUDE for this, and
 * then the chosen company again to check its options.
 */
export async function listCompanyChoicesForEvent(
  eventId: string,
  optionIds: string[]
): Promise<Array<{ id: string; name: string; eligible: boolean }>> {
  try {
    const attending = await attendingCompaniesWhere(eventId);
    const academicYearId = attending.companyCareerEventOptions.some.academic_year_id;
    // Option ids are stored as typed by the form editor; a non-uuid could
    // never match and would make Postgres reject the whole query.
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const validOptionIds = optionIds.filter((id) => uuid.test(id));
    const rows = await prisma.company.findMany({
      where: attending,
      select: {
        id: true,
        name: true,
        companyCareerEventOptions: {
          where: { academic_year_id: academicYearId, status: "sold", career_event_option_id: { in: validOptionIds } },
          select: { id: true },
          take: 1,
        },
      },
      orderBy: { name: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name ?? "",
      eligible: optionIds.length === 0 || row.companyCareerEventOptions.length > 0,
    }));
  } catch (error) {
    console.error("[listCompanyChoicesForEvent] Error listing companies for event:", error);
    return [];
  }
}

/**
 * The companies getCompaniesForEvent() returns, in the same order, as public
 * CompanyCards for the event page's "Explore companies" grid. That endpoint
 * used to send the full public company -- every relation loaded, both
 * descriptions sanitised through DOMPurify -- about 5 KB per company, most of
 * the time spent sanitising long descriptions the grid never shows. Only the
 * short description, which the grid does show, is sanitised here.
 */
export async function listCompanyCardsForEvent(eventId: string): Promise<CompanyCard[]> {
  try {
    const rows = await prisma.company.findMany({
      where: await attendingCompaniesWhere(eventId),
      select: COMPANY_CARD_SELECT,
      orderBy: { name: "asc" },
    });
    const out = rows.map((row) => {
      const card = shapeCompanyCard(row);
      return { ...card, short_description: card.short_description && sanitizeRichText(card.short_description) };
    });
    return out;
  } catch (error) {
    console.error("[listCompanyCardsForEvent] Error fetching companies for event:", error);
    return [];
  }
}

/** Names of the given companies. */
export async function listCompanyNames(ids: string[]): Promise<{ id: string; name: string | null }[]> {
  if (ids.length === 0) return [];
  return prisma.company.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
}

/**
 * The given companies with their representatives' names and emails (form
 * reminders). `primary_contact_id` and each rep's `status` let the caller
 * narrow a company to its primary contact with primaryContactOf().
 */
export async function listCompaniesWithRepresentatives(ids: string[]) {
  if (ids.length === 0) return [];
  return prisma.company.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      primary_contact_id: true,
      users: { select: { id: true, email: true, first_name: true, last_name: true, status: true } },
    },
  });
}

/**
 * Account statuses automated company mail goes to: live, or waiting on its
 * invitation -- the same two the password-reset mail serves. Never archived
 * or pending accounts.
 */
const MAILABLE_REP_STATUSES = ["active", "invited"];

/** Whether automated company mail may go to this representative. */
function isMailableRep(rep: { status: string; email: string | null }): boolean {
  return MAILABLE_REP_STATUSES.includes(rep.status) && Boolean(rep.email?.trim());
}

/**
 * The company's primary contact among `reps` (its own users), or undefined
 * when none is set or the one set can no longer be mailed -- archived since,
 * or moved to another company, which `reps` then no longer holds. Undefined
 * means: mail whoever the caller mailed before BR-66.
 */
export function primaryContactOf<R extends { id: string; status: string; email: string | null }>(
  company: { primary_contact_id: string | null },
  reps: R[]
): R | undefined {
  if (!company.primary_contact_id) return undefined;
  const rep = reps.find((r) => r.id === company.primary_contact_id);
  return rep && isMailableRep(rep) ? rep : undefined;
}

export type CompanyMailRecipient = {
  email: string;
  first_name: string | null;
  last_name: string | null;
};

/**
 * Who automated mail for a company goes to (BR-66): its primary contact when
 * one is set and can be mailed, else every active or invited representative
 * with an address. Empty when the company has nobody to mail.
 */
export async function companyPrimaryContactRecipients(companyId: string): Promise<CompanyMailRecipient[]> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      primary_contact_id: true,
      users: {
        where: { status: { in: MAILABLE_REP_STATUSES }, email: { not: null } },
        select: { id: true, email: true, first_name: true, last_name: true, status: true },
      },
    },
  });
  if (!company) return [];
  const mailable = company.users.filter(isMailableRep);
  const primary = primaryContactOf(company, mailable);
  return (primary ? [primary] : mailable).map((r) => ({
    email: r.email!.trim(),
    first_name: r.first_name,
    last_name: r.last_name,
  }));
}

/**
 * The email of each given company's assigned salesperson, keyed by company id
 * (form reminders cc them, BR-65). Companies without a salesperson, or whose
 * salesperson's account is not active or invited or has no address, are left
 * out -- the same accounts automated company mail would skip.
 */
export async function companySalespersonEmails(companyIds: string[]): Promise<Map<string, string>> {
  if (companyIds.length === 0) return new Map();
  const companies = await prisma.company.findMany({
    where: { id: { in: companyIds }, salesperson_id: { not: null } },
    select: { id: true, salesperson: { select: { email: true, status: true } } },
  });
  const emails = new Map<string, string>();
  for (const c of companies) {
    if (c.salesperson && isMailableRep(c.salesperson)) emails.set(c.id, c.salesperson.email!.trim());
  }
  return emails;
}

/** setPrimaryContact() refusing a user; the message is safe to show. */
export class PrimaryContactError extends Error {}

/**
 * Makes `userId` the company's primary contact, or clears it with null so
 * mail goes to every active or invited representative again. The only write path for
 * `primary_contact_id` (toCompanyWrite() drops it): the user must be a
 * representative of this very company whose account can be mailed, and
 * anyone else is refused rather than quietly clearing the field.
 */
export async function setPrimaryContact(companyId: string, userId: string | null): Promise<Company> {
  if (userId !== null) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { company_id: true, status: true, email: true },
    });
    if (!user || user.company_id !== companyId) {
      throw new PrimaryContactError("That person is not a representative of this company.");
    }
    if (!isMailableRep(user)) {
      throw new PrimaryContactError("Only an active or invited representative with an email address can be the primary contact.");
    }
  }
  const row = await prisma.company.update({
    where: { id: companyId },
    data: { primary_contact_id: userId, date_updated: new Date() },
    include: COMPANY_INCLUDE,
  });
  return shapeCompany(row) as Company;
}
