/**
 * The name of whoever filled in a registration, for scans and the attendant page.
 *
 * An admin can pick the first / last / full name fields per form in the
 * "Scanning columns" dialog (scanning_columns.first_name etc.). A slot that is
 * not picked is guessed from the field names: the form builder derives a
 * field's name from its label ("First name" -> `first_name`, "Full name" ->
 * `full_name`, "Name" -> `name`), while forms from the Directus era used
 * `firstname` / `lastname` / `name` / `surname`. Names are matched with case,
 * spaces and underscores ignored, in English and Dutch.
 *
 * Order:
 * 1. first + last name, when both are filled in;
 * 2. a full name, completed with the last name when it holds only a first
 *    name (old forms: `name` + `surname`);
 * 3. the name of the student account that submitted the form;
 * 4. whatever part of the name the form has.
 * Returns "" when nothing is known; callers show "Unknown".
 */

export type NameColumns = { first_name?: string; last_name?: string; full_name?: string }

/**
 * Details the app stores with a registration from the account of the student
 * who submitted it while logged in (src/app/actions/forms.ts). They are not
 * form fields, but the Scanning columns dialog offers them for every slot.
 * Event registrations do not store `_student_email` (they ask for an e-mail).
 */
export const STUDENT_ACCOUNT_FIELDS = [
  { name: "_student_full_name", label: "Student full name" },
  { name: "_student_username", label: "Student username" },
  { name: "_student_email", label: "Student email" },
  { name: "_student_university", label: "Student university" },
  { name: "_student_university_status", label: "Student university status" },
] as const

/** True for a `_student_*` key: the same in every version, so it needs no per-version lookup. */
export const isStudentAccountField = (name: string) => name.startsWith("_student_")

const normalize = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "")

const GUESS = {
  first_name: new Set(["firstname", "givenname", "voornaam"]),
  last_name: new Set(["lastname", "surname", "familyname", "achternaam", "familienaam"]),
  full_name: new Set(["fullname", "name", "volledigenaam", "naam"]),
} as const

function clean(value: unknown): string {
  if (typeof value !== "string") return ""
  const v = value.trim()
  return v && v !== "Unknown" ? v : ""
}

/**
 * The e-mail for a scan: the field picked in the Scanning columns dialog,
 * else the form's `email` answer, else the student account's e-mail.
 */
export function getAttendeeEmail(data: Record<string, unknown>, columns?: { email?: string } | null): string {
  const picked = columns?.email
  return (picked ? clean(data[picked]) : "") || clean(data.email) || clean(data._student_email)
}

/** The first field name that looks like `slot`. `_student_*` keys are added by the app, not answers. */
function guessField(names: string[], slot: keyof NameColumns): string | undefined {
  return names.find((n) => !n.startsWith("_") && GUESS[slot].has(normalize(n)))
}

/** The name fields the automatic guess picks among a form's field names (pre-fills the admin dialog). */
export function guessNameColumns(fieldNames: string[]): NameColumns {
  const guess: NameColumns = {}
  for (const slot of ["first_name", "last_name", "full_name"] as const) {
    const field = guessField(fieldNames, slot)
    if (field) guess[slot] = field
  }
  return guess
}

export function getAttendeeName(
  data: Record<string, unknown>,
  accountName?: string | null,
  columns?: NameColumns | null
): string {
  const keys = Object.keys(data)
  const value = (slot: keyof NameColumns): string => {
    // Picked in the dialog: that field, or "" for an explicit "none".
    const picked = columns?.[slot]
    if (picked !== undefined) return picked ? clean(data[picked]) : ""
    // Guess: the first matching answer that is filled in.
    for (const key of keys) {
      if (guessField([key], slot)) {
        const v = clean(data[key])
        if (v) return v
      }
    }
    return ""
  }
  const first = value("first_name")
  const last = value("last_name")
  const full = value("full_name")
  const account = clean(data._student_full_name) || clean(accountName)

  if (first && last) return `${first} ${last}`
  if (full && last && !full.toLowerCase().includes(last.toLowerCase())) return `${full} ${last}`
  if (full && /\s/.test(full)) return full
  if (account) return account
  return full || first || last
}
