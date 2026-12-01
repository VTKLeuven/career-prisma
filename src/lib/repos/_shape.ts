// lib/repos/_shape.ts
//
// Directus returned many-to-many relations as arrays of junction rows, so the
// rest of the application reads shapes like:
//
//   company.options  -> [{ career_event_option_id: { …option } }]
//   company.category -> [{ master_id: { …master } }]
//
// Prisma returns the junction rows too, but names the nested relation after the
// model (`careerEventOption`, `master`). Rather than rewrite every consumer,
// the repos map Prisma results back into the shapes those consumers already
// expect. This keeps the Directus removal confined to src/lib/repos.
//
// These mappers are the one place that knows about the old shape. When a
// consumer is eventually updated to read Prisma's shape directly, delete the
// corresponding mapper rather than adding a second variant.

import { sanitizeRichText } from "@/lib/sanitize-html";
import type { CompanyCard } from "@/lib/schema";

type Nullable<T> = T | null | undefined;

/** PostgreSQL `date`/`time` values are Date objects in Prisma, while the
 * compatibility API promises the strings Directus returned. */
export function shapeDate(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export function shapeTime(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(11, 19);
  const text = String(value);
  const isoTime = text.match(/T(\d{2}:\d{2}:\d{2})/);
  return isoTime?.[1] ?? text;
}

/** Wraps a list of junction rows back into Directus' `{ <fk>: <entity> }` form. */
function junction<Row, Key extends string>(
  rows: Nullable<Row[]>,
  key: Key,
  pick: (row: Row) => unknown
): Array<Record<Key, unknown>> {
  if (!rows?.length) return [];
  return rows
    .map((row) => pick(row))
    .filter((v) => v != null)
    .map((v) => ({ [key]: v }) as Record<Key, unknown>);
}

/** The Prisma `include` that produces everything the legacy Company shape needs. */
export const COMPANY_INCLUDE = {
  // Representatives. Their password hash and token columns are left out by the
  // client-wide omit in lib/prisma.ts.
  users: true,
  salesperson: { select: { id: true, first_name: true, last_name: true } },
  companyMasters: { include: { master: true } },
  // `grants` on every sub-option: shapeCompany() turns them into the company's
  // `grants` list, which the access checks in lib/utils/company-access.ts read.
  companyCareerSubOptions: {
    include: { careerSubOption: { include: { grants: true } }, academicYear: true },
  },
  companyCareerEventOptions: {
    include: {
      academicYear: true,
      careerEventOption: {
        include: {
          academicYear: true,
          careerEventOptionEvents: { include: { careerEvent: { include: { academicYear: true } } } },
          careerEventOptionSubOptions: {
            include: { careerSubOption: { include: { grants: true } } },
          },
        },
      },
    },
  },
} as const;

type CompanyRow = Record<string, any>;

/** The option / sub-option sale rows sold in the academic year running now. */
function currentSales(links: Nullable<CompanyRow[]>): CompanyRow[] {
  const now = Date.now();
  const isCurrentYear = (year: Record<string, any> | null | undefined) => {
    if (!year?.start_of_year || !year?.end_of_year) return false;
    return new Date(year.start_of_year).getTime() <= now && new Date(year.end_of_year).getTime() >= now;
  };
  return (links ?? []).filter(
    (link) => (link.status ?? "sold") === "sold" && (!link.academicYear || isCurrentYear(link.academicYear))
  );
}

/**
 * The grant types the company holds this academic year: from sub-options it
 * bought, and from those inside the packages it bought. This is what the
 * "for the year it is sold" grants check; CV books, kept for good, are
 * worked out across all years in lib/repos/cv-book.ts instead.
 */
function grantTypesOf(currentSubOptionLinks: CompanyRow[], currentOptionLinks: CompanyRow[]): string[] {
  const grantTypes = new Set<string>();
  const addGrants = (subOption: { grants?: { type: string }[] } | null | undefined) => {
    for (const grant of subOption?.grants ?? []) grantTypes.add(grant.type);
  };
  for (const link of currentSubOptionLinks) addGrants(link.careerSubOption);
  for (const link of currentOptionLinks) {
    for (const r of link.careerEventOption?.careerEventOptionSubOptions ?? []) addGrants(r.careerSubOption);
  }
  return Array.from(grantTypes);
}

/** Maps a Prisma company (loaded with COMPANY_INCLUDE) to the legacy shape. */
export function shapeCompany(row: Nullable<CompanyRow>): any {
  if (!row) return null;

  const {
    users,
    salesperson,
    companyMasters,
    companyCareerSubOptions,
    companyCareerEventOptions,
    logo_id,
    page_image_id,
    salesperson_id,
    ...rest
  } = row;

  const currentOptionLinks = currentSales(companyCareerEventOptions);
  const currentSubOptionLinks = currentSales(companyCareerSubOptions);

  return {
    ...rest,
    // Directus exposed these as bare file/user ids under the un-suffixed name.
    logo: logo_id ?? null,
    page_image: page_image_id ?? null,
    salesperson: salesperson ?? salesperson_id ?? null,

    representatives: users ?? [],
    grants: grantTypesOf(currentSubOptionLinks, currentOptionLinks),
    category: junction(companyMasters, "master_id", (r: any) => r.master),
    sub_options: junction(
      currentSubOptionLinks,
      "career_sub_option_id",
      (r: any) => r.careerSubOption
    ),
    options: junction(
      currentOptionLinks,
      "career_event_option_id",
      (r: any) => shapeCareerEventOption(r.careerEventOption)
    ),
    option_history: (companyCareerEventOptions ?? []).map((link: Record<string, any>) => ({
      id: String(link.id),
      academic_year: link.academicYear ?? null,
      price_at_sale: link.price_at_sale ?? null,
      name_at_sale: link.name_at_sale ?? link.careerEventOption?.name ?? null,
      status: link.status ?? "sold",
      date_created: link.date_created ?? null,
      option: shapeCareerEventOption(link.careerEventOption),
    })),
    sub_option_history: (companyCareerSubOptions ?? []).map((link: Record<string, any>) => ({
      id: String(link.id),
      academic_year: link.academicYear ?? null,
      price_at_sale: link.price_at_sale ?? null,
      name_at_sale: link.name_at_sale ?? link.careerSubOption?.name ?? null,
      status: link.status ?? "sold",
      date_created: link.date_created ?? null,
      sub_option: link.careerSubOption ?? null,
    })),
  };
}

/** Maps a Prisma career event option, including its nested junctions. */
export function shapeCareerEventOption(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const { careerEventOptionEvents, careerEventOptionSubOptions, academicYear, ...rest } = row;
  return {
    ...rest,
    academic_year: academicYear ?? null,
    events: junction(
      careerEventOptionEvents,
      "career_event_id",
      (r: any) => shapeCareerEvent(r.careerEvent)
    ),
    sub_options: junction(
      careerEventOptionSubOptions,
      "career_sub_option_id",
      (r: any) => r.careerSubOption
    ),
  };
}

/** Career-event dates and hours were plain strings in the Directus API. */
export function shapeCareerEvent(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const {
    date,
    start_hour,
    end_hour,
    image_id,
    image: _image,
    careerEventOptionEvents: _careerEventOptionEvents,
    academicYear,
    ...rest
  } = row;
  return {
    ...rest,
    academic_year: academicYear ?? null,
    date: shapeDate(date),
    start_hour: shapeTime(start_hour),
    end_hour: shapeTime(end_hour),
    image: image_id ?? null,
  };
}

/** Maps a Prisma order (loaded with ORDER_INCLUDE) to the legacy shape. */
export function shapeOrder(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const { booth, shifter, booth_id, shifter_id, ...rest } = row;
  return {
    ...rest,
    booth: booth ? shapeBooth(booth) : (booth_id ?? null),
    shifter: shifter ?? shifter_id ?? null,
  };
}

export const ORDER_INCLUDE = {
  booth: { include: { company: true } },
  shifter: true,
} as const;

/** Maps a Prisma booth to the legacy shape (`Floorplan`, `company`). */
export function shapeBooth(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const { floorplan_id, company_id, floorplan, company, ...rest } = row;
  return {
    ...rest,
    company: company ? shapeCompany(company) : (company_id ?? null),
    // The legacy schema spells this field `Floorplan` on Booth.
    Floorplan: floorplan ?? floorplan_id ?? null,
  };
}

/** `logo` was a bare file id in the Directus payload, not an expanded object. */
export function shapeMaster(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const { logo_id, logo, ...rest } = row;
  return { ...rest, logo: logo_id ?? null };
}

export const FACULTY_INCLUDE = {
  facultyMasters: { include: { master: true } },
} as const;

/** Faculty.masters is junction-wrapped: `[{ master_id: Master }]`. */
export function shapeFaculty(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const { logo_id, logo, facultyMasters, ...rest } = row;
  return {
    ...rest,
    logo: logo_id ?? null,
    masters: junction(facultyMasters, "master_id", (r: any) =>
      r.master ? shapeMaster(r.master) : null
    ),
  };
}

/** Speaker with its representative (and that person's company) expanded. */
export const SPEAKER_INCLUDE = {
  representative: { include: { company: true } },
  time: true,
} as const;

export function shapeSpeaker(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const { representative_id, time_id, representative, time, ...rest } = row;
  return {
    ...rest,
    time: shapeTimetable(time),
    representative: representative
      ? {
          ...representative,
          avatar: representative.avatar ?? null,
          company: representative.company
            ? {
                ...representative.company,
                logo: representative.company.logo_id ?? null,
              }
            : null,
        }
      : null,
  };
}

/** Timetable hours are also exposed as Directus-style `HH:mm:ss` strings. */
export function shapeTimetable(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const { start_time, end_time, speaker, ...rest } = row;
  return {
    ...rest,
    start_time: shapeTime(start_time),
    end_time: shapeTime(end_time),
    ...(speaker !== undefined ? { speaker: shapeSpeaker(speaker) } : {}),
  };
}

/**
 * Everything an event page needs.
 *
 * Note `careerEventPageTimetables` rather than `timetableCareerEventPages`:
 * two junction tables link these models, and Directus' relation metadata shows
 * career_event_page_timetable backs the `timetable` alias (48 rows) while
 * timetable_career_event_page backs `timetable.events` (33 rows).
 */
export const EVENT_PAGE_INCLUDE = {
  event: { include: { academicYear: true } },
  floorplan: true,
  careerEventPageTimetables: {
    include: { timetable: { include: { speaker: { include: SPEAKER_INCLUDE } } } },
    orderBy: { timetable: { start_time: "asc" } },
  },
  careerEventPageCompanies: { include: { company: { include: COMPANY_INCLUDE } } },
  careerEventPageSpeakers: { include: { speaker: { include: SPEAKER_INCLUDE } } },
} as const;

/** Maps a Prisma event page into the junction-wrapped shape actions/events.ts flattens. */
export function shapeEventPage(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const {
    event_id,
    event,
    image_id,
    floorplan_id,
    image,
    companyGuide,
    careerEventPageTimetables,
    careerEventPageCompanies,
    careerEventPageSpeakers,
    ...rest
  } = row;

  return {
    ...rest,
    event: shapeCareerEvent(event),
    // Consumers pass these straight to getFileUrl / check for a string.
    image: image_id ?? null,
    timetable: junction(careerEventPageTimetables, "timetable_id", (r: any) =>
      shapeTimetable(r.timetable)
    ),
    companies: junction(careerEventPageCompanies, "company_id", (r: any) =>
      shapeCompany(r.company)
    ),
    speakers: junction(careerEventPageSpeakers, "speaker_id", (r: any) =>
      shapeSpeaker(r.speaker)
    ),
  };
}

/** Schedule keeps `event` and `pdf` as bare ids; `master` is expanded. */
export function shapeSchedule(row: Nullable<CompanyRow>): any {
  if (!row) return null;
  const { event_id, pdf_id, master_id, event, pdf, master, ...rest } = row;
  return {
    ...rest,
    event: event_id ?? null,
    pdf: pdf_id ?? null,
    master: master ? shapeMaster(master) : (master_id ?? null),
  };
}

/* ------------------------------------------------------------------ *
 * Public payloads
 *
 * The shapes above are what the back office works with. Public pages and
 * endpoints (event pages, company pages, the floorplan) get trimmed copies:
 * no company staff contact details and no sales history. These run at the
 * public boundary rather than in the shapes, because the admin screens do
 * need the full objects.
 * ------------------------------------------------------------------ */

/** User columns that identify or reach a person and that no public page shows. */
const PRIVATE_PERSON_FIELDS = ["email", "tel", "status", "role_id", "last_access", "company_id"] as const;

/** A user (speaker, representative) as public pages may see them: name, title, photo, company. */
export function toPublicPerson<T>(person: T): T {
  if (!person || typeof person !== "object") return person;
  const copy: Record<string, unknown> = { ...(person as Record<string, unknown>) };
  for (const field of PRIVATE_PERSON_FIELDS) delete copy[field];
  return copy as T;
}

/**
 * A shaped company without its sales (prices paid) history, with its
 * representatives reduced to `toPublicPerson` -- the floorplan app shows stand
 * representatives by name, but nothing public needs their email or phone --
 * and with its descriptions sanitised: representatives write them and public
 * pages render them as HTML.
 */
export function toPublicCompany<T>(company: T): T {
  if (!company || typeof company !== "object") return company;
  const {
    representatives,
    option_history: _optionHistory,
    sub_option_history: _subOptionHistory,
    // Internal bookkeeping for the vacancy-access mail (BR-24): says when the
    // company bought the vacancy platform, which is nobody else's business.
    vacancy_access_notified_at: _vacancyAccessNotifiedAt,
    // Which rep gets the company's mail (BR-66) is internal too.
    primary_contact_id: _primaryContactId,
    short_description,
    long_description,
    ...rest
  } = company as Record<string, unknown>;
  return {
    ...rest,
    short_description: typeof short_description === "string" ? sanitizeRichText(short_description) : short_description,
    long_description: typeof long_description === "string" ? sanitizeRichText(long_description) : long_description,
    representatives: Array.isArray(representatives) ? representatives.map(toPublicPerson) : [],
  } as T;
}

/**
 * The Prisma `select` behind a CompanyCard: the card's own columns, and only
 * the sale rows and grant types grantTypesOf() needs. COMPANY_INCLUDE loads
 * every relation of the company, every year's sales with their events and
 * representatives included -- for a logo grid that shows none of it.
 */
const SALE_YEAR_SELECT = { select: { start_of_year: true, end_of_year: true } } as const;
const GRANT_TYPES_SELECT = { select: { grants: { select: { type: true } } } } as const;
export const COMPANY_CARD_SELECT = {
  id: true,
  name: true,
  status: true,
  logo_id: true,
  short_description: true,
  companyCareerSubOptions: {
    select: { status: true, academicYear: SALE_YEAR_SELECT, careerSubOption: GRANT_TYPES_SELECT },
  },
  companyCareerEventOptions: {
    select: {
      status: true,
      academicYear: SALE_YEAR_SELECT,
      careerEventOption: {
        select: { careerEventOptionSubOptions: { select: { careerSubOption: GRANT_TYPES_SELECT } } },
      },
    },
  },
} as const;

/**
 * Maps a company loaded with COMPANY_CARD_SELECT to a CompanyCard. Its grants
 * are worked out exactly as shapeCompany() does. The short description is
 * returned as stored: sanitise it before it reaches a browser.
 */
export function shapeCompanyCard(row: CompanyRow): CompanyCard {
  return {
    id: row.id,
    name: row.name ?? null,
    status: row.status,
    logo: row.logo_id ?? null,
    short_description: row.short_description ?? null,
    grants: grantTypesOf(currentSales(row.companyCareerSubOptions), currentSales(row.companyCareerEventOptions)),
  };
}

/** Narrows an already shaped (and, if public, already sanitised) company to a CompanyCard. */
export function toCompanyCard(company: CompanyCard): CompanyCard {
  return {
    id: company.id,
    name: company.name ?? null,
    status: company.status,
    logo: company.logo ?? null,
    short_description: company.short_description ?? null,
    grants: company.grants ?? [],
  };
}

/**
 * A speaker whose representative is reduced to `toPublicPerson`, and whose
 * representative's company (a raw row) to `toPublicCompany`.
 */
export function toPublicSpeaker<T>(speaker: T): T {
  if (!speaker || typeof speaker !== "object") return speaker;
  const s = speaker as Record<string, unknown>;
  if (!s.representative || typeof s.representative !== "object") return speaker;
  const representative = toPublicPerson(s.representative) as Record<string, unknown>;
  return {
    ...s,
    representative: representative.company
      ? { ...representative, company: toPublicCompany(representative.company) }
      : representative,
  } as T;
}
