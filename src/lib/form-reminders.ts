// lib/form-reminders.ts — reminder mail to companies that have not filled in
// a company form yet (BR-65): the default template, its {tags}, the HTML it
// becomes, and the rule for when a company is due another one.
//
// Client-safe and free of database access on purpose: the admin dialogs
// import the defaults and the tag list, the manual send route
// (/api/admin/forms/<id>/send-reminders) and the cron
// (/api/cron/form-reminders) share the rendering so the two mails cannot
// drift, and the due rule is a plain function that can be checked without a
// database. The queries behind it live in lib/repos/forms.ts.

import type { FormReminderSettings } from "@/lib/schema";

/** Subject the reminder dialogs start from; `{form_name}` is filled in per form. */
export const DEFAULT_REMINDER_SUBJECT = "Reminder: Please Complete {form_name}";

/** Body the reminder dialogs start from. Plain text: blank lines separate paragraphs. */
export const DEFAULT_REMINDER_CONTENT =
  "Dear {name},\n\nThis is a reminder that your company {company} still needs to complete the form {form_name}.\n\nPlease complete the form by clicking the link below:\n\n{form_link}\n\nIf you have any questions, please don't hesitate to contact us.\n\nBest regards,\nThe VTK Career Team";

export const DEFAULT_REMINDER_INTERVAL_WEEKS = 2;
/** A year. Anything longer is a typo, not a schedule. */
export const MAX_REMINDER_INTERVAL_WEEKS = 52;
const MAX_REMINDER_SUBJECT_LENGTH = 255;
const MAX_REMINDER_CONTENT_LENGTH = 20_000;

/** The tags a reminder subject or body may use, for the editors' legends. */
export const REMINDER_TAGS = [
  { tag: "{company}", description: "the company's name" },
  { tag: "{name}", description: "the recipient's name" },
  { tag: "{form_name}", description: "the form's display name" },
  { tag: "{weeks_open}", description: "whole weeks since the active version was created" },
  { tag: "{form_link}", description: "a button linking to the form (the plain URL in a subject)" },
] as const;

/** What a form without (valid) settings means: no automatic reminders. */
export function disabledReminderSettings(): FormReminderSettings {
  return {
    enabled: false,
    interval_weeks: DEFAULT_REMINDER_INTERVAL_WEEKS,
    subject: DEFAULT_REMINDER_SUBJECT,
    content: DEFAULT_REMINDER_CONTENT,
  };
}

function isValidInterval(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_REMINDER_INTERVAL_WEEKS;
}

/**
 * `forms.reminder_settings` as stored, read leniently: null, a non-object or
 * a bad interval all come back disabled, and a missing subject or body falls
 * back to the default. Never throws -- the cron reads every form with it, and
 * one malformed row must not stop the others.
 */
export function parseReminderSettings(raw: unknown): FormReminderSettings {
  const fallback = disabledReminderSettings();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const r = raw as Record<string, unknown>;
  const intervalOk = isValidInterval(r.interval_weeks);
  return {
    enabled: r.enabled === true && intervalOk,
    interval_weeks: intervalOk ? (r.interval_weeks as number) : fallback.interval_weeks,
    subject: typeof r.subject === "string" && r.subject.trim() ? r.subject : fallback.subject,
    content: typeof r.content === "string" && r.content.trim() ? r.content : fallback.content,
  };
}

/** validateReminderSettings() refusing an edit; the message is safe to show. */
export class ReminderSettingsError extends Error {}

/**
 * Settings sent by the admin edit dialog, checked strictly before they are
 * stored -- unlike parseReminderSettings(), a bad value is refused rather
 * than quietly replaced, so an admin never saves something other than what
 * they typed. A disabled schedule keeps its template for when it is switched
 * back on.
 */
export function validateReminderSettings(input: unknown): FormReminderSettings {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ReminderSettingsError("Reminder settings are missing.");
  }
  const r = input as Record<string, unknown>;
  if (typeof r.enabled !== "boolean") throw new ReminderSettingsError("Reminders must be switched on or off.");
  const interval = typeof r.interval_weeks === "string" ? Number(r.interval_weeks) : r.interval_weeks;
  if (!isValidInterval(interval)) {
    throw new ReminderSettingsError(`The reminder interval must be a whole number of weeks from 1 to ${MAX_REMINDER_INTERVAL_WEEKS}.`);
  }
  const subject = typeof r.subject === "string" ? r.subject.trim() : "";
  const content = typeof r.content === "string" ? r.content : "";
  if (r.enabled && (!subject || !content.trim())) {
    throw new ReminderSettingsError("Automatic reminders need a subject and a message.");
  }
  if (subject.length > MAX_REMINDER_SUBJECT_LENGTH) {
    throw new ReminderSettingsError(`The reminder subject can be at most ${MAX_REMINDER_SUBJECT_LENGTH} characters.`);
  }
  if (content.length > MAX_REMINDER_CONTENT_LENGTH) {
    throw new ReminderSettingsError("The reminder message is too long.");
  }
  return {
    enabled: r.enabled,
    interval_weeks: interval,
    subject: subject || DEFAULT_REMINDER_SUBJECT,
    content: content.trim() ? content : DEFAULT_REMINDER_CONTENT,
  };
}

// ---------------------------------------------------------------- rendering

export type ReminderTemplateValues = {
  /** The recipient's name; "there" when the account has none. */
  name: string;
  company: string;
  form_name: string;
  /** What `{form_link}` becomes: reminderFormLinkHtml() in a body, the URL in a subject. */
  form_link_html: string;
  weeks_open: number;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const TAG_PATTERN = /\{(name|company|form_name|form_link|weeks_open)\}/g;

/**
 * Fills in `{name} {company} {form_name} {form_link} {weeks_open}`; anything
 * else in braces is left as typed. With `escapeValues` the names are
 * HTML-escaped (for a body; a company called "A & B" must not break the
 * markup) -- `form_link_html` never is, it is markup by design.
 */
export function renderReminderTemplate(
  template: string,
  values: ReminderTemplateValues,
  { escapeValues = false }: { escapeValues?: boolean } = {}
): string {
  const text = (s: string) => (escapeValues ? escapeHtml(s) : s);
  return template.replace(TAG_PATTERN, (_match, tag: string) => {
    switch (tag) {
      case "name":
        return text(values.name);
      case "company":
        return text(values.company);
      case "form_name":
        return text(values.form_name);
      case "weeks_open":
        return String(values.weeks_open);
      default:
        return values.form_link_html;
    }
  });
}

/** Where a company fills in a company form. */
export function companyFormUrl(eventId: string, slug: string): string {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_FORM_DOMAIN || "http://localhost:3000";
  return `${baseUrl}/forms/company/${eventId}/${slug}`;
}

/** The "Complete Form" button `{form_link}` turns into, with the URL spelled out below it. */
export function reminderFormLinkHtml(formUrl: string): string {
  const url = escapeHtml(formUrl);
  return `<a href="${url}" style="display: inline-block; padding: 12px 24px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 5px; margin: 20px 0; font-weight: 500;">Complete Form</a><br><br><p style="word-break: break-all; color: #2563eb;">${url}</p>`;
}

/**
 * The body as HTML. A template with tags of its own is taken as HTML and
 * left as is; plain text -- what the textareas produce -- is escaped, blank
 * lines become paragraphs and single line breaks `<br>`. The choice is made on
 * the template, before the tags are filled in: deciding afterwards (as the
 * manual route used to) saw the `{form_link}` button's markup, took every
 * plain-text reminder for HTML and ran its paragraphs together.
 */
function reminderBodyHtml(content: string, values: ReminderTemplateValues): string {
  const isHtml = /<[a-z/!][^>]*>/i.test(content);
  if (isHtml) {
    let body = renderReminderTemplate(content, values, { escapeValues: true });
    if (!body.includes("<p") && !body.includes("<div")) body = `<p>${body}</p>`;
    return body;
  }
  return content
    .split(/\r?\n[ \t]*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => {
      const html = renderReminderTemplate(escapeHtml(paragraph).replace(/\r?\n/g, "<br>"), values, {
        escapeValues: true,
      });
      // The link brings its own block markup; a <p> around it would nest.
      return paragraph === "{form_link}" ? `<div>${html}</div>` : `<p>${html}</p>`;
    })
    .join("\n");
}

function reminderDocument(body: string): string {
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
      body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        line-height: 1.6;
        color: #333;
        margin: 0;
        padding: 0;
        background-color: #f5f5f5;
      }
      .container {
        max-width: 600px;
        margin: 0 auto;
        padding: 40px 20px;
        background-color: #ffffff;
      }
    </style>
  </head>
  <body>
    <div class="container">
      ${body}
    </div>
  </body>
</html>`;
}

/**
 * One reminder, ready for sendEmail(): the subject as plain text (where
 * `{form_link}` is the bare URL) and the body as a full HTML document.
 */
export function buildReminderEmail(
  template: { subject: string; content: string },
  values: Omit<ReminderTemplateValues, "form_link_html"> & { form_url: string }
): { subject: string; html: string } {
  const { form_url, ...rest } = values;
  const subject = renderReminderTemplate(template.subject, { ...rest, form_link_html: form_url })
    .replace(/[\r\n]+/g, " ")
    .trim();
  const html = reminderDocument(reminderBodyHtml(template.content, { ...rest, form_link_html: reminderFormLinkHtml(form_url) }));
  return { subject, html };
}

// ---------------------------------------------------------------- schedule

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/**
 * The cron runs once a day, never at exactly the same second. Without some
 * slack a run that starts a minute earlier than the one that sent the last
 * reminder would find it 13 days 23:59 old and push a two-weekly reminder to
 * day 15. Twelve hours keeps "every N weeks" on the same calendar day while
 * still being far from a second mail on the same day.
 */
const REMINDER_SCHEDULE_SLACK_MS = 12 * 60 * 60 * 1000;

/** Whether `since` is at least `intervalWeeks` old, give or take the slack. */
function intervalPassed(since: Date, intervalWeeks: number, now: Date): boolean {
  return now.getTime() - since.getTime() >= intervalWeeks * WEEK_MS - REMINDER_SCHEDULE_SLACK_MS;
}

/**
 * When a company's first automatic reminder starts counting: the later of the
 * form opening (its active version's creation, as for `{weeks_open}`) and the
 * company coming to have to fill it in (`assigned_at`). Null when neither is
 * known.
 */
export function firstReminderDueFrom(
  formOpenedAt: Date | null | undefined,
  assignedAt: Date | null | undefined
): Date | null {
  const times = [formOpenedAt, assignedAt]
    .filter((d): d is Date => d instanceof Date && Number.isFinite(d.getTime()))
    .map((d) => d.getTime());
  return times.length > 0 ? new Date(Math.max(...times)) : null;
}

/**
 * Whether a company is due an automatic reminder. Never reminded: once both
 * the form and the company's sale are `intervalWeeks` old
 * (firstReminderDueFrom(); due at once if neither date is known). After that:
 * `intervalWeeks` after the last reminder.
 */
export function isReminderDue(
  lastSentAt: Date | null | undefined,
  firstDueFrom: Date | null,
  intervalWeeks: number,
  now: Date = new Date()
): boolean {
  if (lastSentAt) return intervalPassed(lastSentAt, intervalWeeks, now);
  return !firstDueFrom || intervalPassed(firstDueFrom, intervalWeeks, now);
}

/**
 * Of the companies that still have not filled the form in, those due a
 * reminder now (isReminderDue()): a first one only once the form opened at
 * `formOpenedAt` and the company's `assigned_at` are both `intervalWeeks`
 * old, a later one `intervalWeeks` after the last.
 */
export function selectDueCompanies<C extends { id: string; assigned_at: Date | null }>(
  missing: C[],
  lastSentByCompany: Map<string, Date>,
  intervalWeeks: number,
  formOpenedAt: Date | null,
  now: Date = new Date()
): C[] {
  return missing.filter((company) =>
    isReminderDue(
      lastSentByCompany.get(company.id),
      firstReminderDueFrom(formOpenedAt, company.assigned_at),
      intervalWeeks,
      now
    )
  );
}

/**
 * `{weeks_open}`: whole weeks since the form opened, taken as the moment its
 * active version was created (there is no publication date). 0 in its first
 * week, and 0 when the date is unknown.
 */
export function weeksOpen(openedAt: Date | string | null | undefined, now: Date = new Date()): number {
  if (!openedAt) return 0;
  const opened = new Date(openedAt).getTime();
  if (!Number.isFinite(opened)) return 0;
  return Math.max(0, Math.floor((now.getTime() - opened) / WEEK_MS));
}
