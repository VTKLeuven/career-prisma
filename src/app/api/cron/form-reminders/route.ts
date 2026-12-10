import { NextRequest, NextResponse } from "next/server";
import { sendEmail } from "@/lib/email";
import { formDisplayName } from "@/lib/form-fields";
import {
  buildReminderEmail,
  companyFormUrl,
  parseReminderSettings,
  selectDueCompanies,
  weeksOpen,
} from "@/lib/form-reminders";
import { companyPrimaryContactRecipients, companySalespersonEmails } from "@/lib/repos/company";
import {
  claimFormReminderSend,
  listCompaniesMissingFormResponse,
  listFormReminderSends,
  listFormsWithRemindersEnabled,
  releaseFormReminderSend,
} from "@/lib/repos/forms";
import { logSystemEvent } from "@/lib/repos/system-logs";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

type FormSummary = {
  formId: number;
  formName: string;
  intervalWeeks: number;
  /** Companies that have not filled the form in. */
  missing: number;
  /** Of those, the ones due a reminder now (selectDueCompanies()). */
  due: number;
  /** Why the form was skipped as a whole, if it was. */
  skipped?: string;
  /** Dry run only: the mail the first due company would get. */
  preview?: {
    companyId: string;
    companyName: string | null;
    to: string[];
    /** The company's assigned salesperson, copied on every mail. */
    cc: string[];
    /** Replies go to the assigned salesperson; absent without one. */
    replyTo?: string;
    subject: string;
    html: string;
  } | null;
};

/**
 * Daily: automatic reminders for company forms (BR-65). For every enabled
 * form with `reminder_settings.enabled`, mails the companies of its event that
 * still have not filled it in -- listCompaniesMissingFormResponse(), the
 * query the responses page's manual reminder dialog uses too -- and that are
 * due: never reminded, once both the form (its active version) and the
 * company's sale are `interval_weeks` old; reminded before, once the last
 * automatic reminder (`form_reminder_sends`) is (selectDueCompanies()).
 * Each company is mailed through its primary contact, or every active or
 * invited representative when it has none (BR-66), with the company's
 * assigned salesperson in cc and as Reply-To, so a company answering the
 * reminder reaches them rather than the sender mailbox; a company with
 * nobody to mail is skipped and counted, and tried again on the next run.
 *
 * Must be called once a day by the external scheduler with
 * `Authorization: Bearer $CRON_SECRET`; the interval is counted in days, so
 * calling it more often does not send more. `?dryRun=1` sends nothing and
 * writes nothing (not even the system log row): it returns per form how many
 * companies are due and the mail the first of them would get.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const secret = process.env.CRON_SECRET;
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dryRunParam = request.nextUrl.searchParams.get("dryRun");
  const dryRun = dryRunParam === "1" || dryRunParam === "true";
  const startedAt = Date.now();
  const durationSeconds = () => Math.round((Date.now() - startedAt) / 1000);
  const now = new Date();

  const logs: string[] = [];
  const log = (msg: string) => {
    logs.push(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
    console.log("[Cron form-reminders]", msg);
  };

  const forms: FormSummary[] = [];
  const counts = {
    formsProcessed: 0,
    due: 0,
    companiesReminded: 0,
    emailsSent: 0,
    /** Due, but no primary contact or active/invited representative with an address. */
    skippedNoEmail: 0,
    /** Another run claimed the company first. */
    skippedConcurrent: 0,
    /** Every mail to the company failed; it is due again on the next run. */
    failedCompanies: 0,
    failedEmails: 0,
  };
  const errors: string[] = [];

  try {
    const candidates = await listFormsWithRemindersEnabled();
    log(`Found ${candidates.length} enabled forms with reminders switched on${dryRun ? " (dry run)" : ""}`);

    for (const form of candidates) {
      const settings = parseReminderSettings(form.reminder_settings);
      const metadata = form.activeVersion?.metadata ?? null;
      const formName = formDisplayName(form, metadata);
      const summary: FormSummary = {
        formId: form.id,
        formName,
        intervalWeeks: settings.interval_weeks,
        missing: 0,
        due: 0,
      };
      forms.push(summary);

      // parseReminderSettings() turns a malformed row (interval < 1, …) off.
      if (!settings.enabled) {
        summary.skipped = "settings invalid";
        continue;
      }
      if (!form.activeVersion || !metadata?.is_company_form || !metadata.event_id || !form.slug) {
        summary.skipped = "no active company-form version linked to an event";
        continue;
      }
      // submitFormResponseAction() refuses answers once the active version's
      // deadline has passed, so a reminder would point at a form that rejects
      // the company. Same reading as there: new Date() on the stored value; a
      // missing or unparseable deadline means there is none.
      const deadline = metadata.deadline ? new Date(metadata.deadline) : null;
      if (deadline && !Number.isNaN(deadline.getTime()) && now > deadline) {
        summary.skipped = "deadline passed";
        continue;
      }
      counts.formsProcessed++;

      try {
        const missing = await listCompaniesMissingFormResponse(form.activeVersion.id);
        if (!missing) {
          summary.skipped = "no active company-form version linked to an event";
          continue;
        }
        const lastSent = await listFormReminderSends(form.id);
        const formOpenedAt = form.activeVersion.created_at ?? form.created_at;
        const due = selectDueCompanies(missing, lastSent, settings.interval_weeks, formOpenedAt, now);
        summary.missing = missing.length;
        summary.due = due.length;
        counts.due += due.length;

        const formUrl = companyFormUrl(String(metadata.event_id), form.slug);
        const formWeeksOpen = weeksOpen(formOpenedAt, now);
        const render = (companyName: string, rep: { first_name: string | null; last_name: string | null }) =>
          buildReminderEmail(settings, {
            name: [rep.first_name, rep.last_name].filter(Boolean).join(" ") || "there",
            company: companyName,
            form_name: formName,
            form_url: formUrl,
            weeks_open: formWeeksOpen,
          });

        const salespeople = await companySalespersonEmails(due.map((c) => c.id));
        const ccFor = (companyId: string) => {
          const email = salespeople.get(companyId);
          return email ? [email] : [];
        };

        if (dryRun) {
          const first = due[0];
          if (!first) {
            summary.preview = null;
            continue;
          }
          const recipients = await companyPrimaryContactRecipients(first.id);
          const email = render(first.name ?? "", recipients[0] ?? { first_name: null, last_name: null });
          summary.preview = {
            companyId: first.id,
            companyName: first.name,
            to: recipients.map((r) => r.email),
            cc: ccFor(first.id),
            replyTo: salespeople.get(first.id),
            subject: email.subject,
            html: email.html,
          };
          continue;
        }

        for (const company of due) {
          const recipients = await companyPrimaryContactRecipients(company.id);
          if (recipients.length === 0) {
            counts.skippedNoEmail++;
            log(`Form ${form.id}: ${company.name ?? company.id} has nobody to mail, skipped`);
            continue;
          }
          const previous = lastSent.get(company.id) ?? null;
          if (!(await claimFormReminderSend(form.id, company.id, previous, now))) {
            counts.skippedConcurrent++;
            continue;
          }

          const cc = ccFor(company.id);
          const replyTo = salespeople.get(company.id);
          let sent = 0;
          for (const rep of recipients) {
            const email = render(company.name ?? "", rep);
            try {
              await sendEmail({ to: rep.email, cc, replyTo, subject: email.subject, html: email.html });
              sent++;
            } catch (err) {
              counts.failedEmails++;
              const msg = err instanceof Error ? err.message : String(err);
              errors.push(`form ${form.id} / company ${company.id}: ${msg}`);
            }
          }
          counts.emailsSent += sent;
          if (sent > 0) {
            counts.companiesReminded++;
          } else {
            counts.failedCompanies++;
            await releaseFormReminderSend(form.id, company.id, now, previous);
          }
        }
        log(`Form ${form.id} "${formName}": ${missing.length} missing, ${due.length} due`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        summary.skipped = `error: ${msg}`;
        errors.push(`form ${form.id}: ${msg}`);
        log(`Error on form ${form.id}: ${msg}`);
      }
    }

    if (dryRun) {
      return NextResponse.json({ ok: true, dryRun: true, ...counts, forms, errors, logs });
    }

    const failed = errors.length > 0;
    log(
      `Done: ${counts.companiesReminded} companies reminded (${counts.emailsSent} emails), ` +
        `${counts.skippedNoEmail} without an address, ${counts.failedCompanies} failed`
    );
    // One row per run, so the status page can tell "ran, had nothing to do"
    // from "has not run at all".
    await logSystemEvent({
      source: "cron",
      level: failed ? "warn" : "info",
      event: "form_reminders",
      message:
        `Form reminders ran: ${counts.companiesReminded} companies reminded across ${counts.formsProcessed} forms, ` +
        `${counts.skippedNoEmail} skipped without an address, ${counts.failedCompanies} failed`,
      details: {
        ...counts,
        ...(failed && { firstErrors: errors.slice(0, 20) }),
        durationSeconds: durationSeconds(),
      },
    });
    return NextResponse.json({
      ok: true,
      ...counts,
      forms: forms.map(({ preview: _preview, ...f }) => f),
      errors,
      logs,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log(`Fatal: ${msg}`);
    if (!dryRun) {
      await logSystemEvent({
        source: "cron",
        level: "error",
        event: "form_reminders",
        message: `Form reminders failed: ${msg}`,
        details: { ...counts, durationSeconds: durationSeconds() },
      });
    }
    return NextResponse.json({ ok: false, error: msg, logs }, { status: 500 });
  }
}
