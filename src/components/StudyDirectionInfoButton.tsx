"use client";

import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { sanitizeStudyDirectionDescription } from "@/lib/study-direction-description";
import { cn } from "@/lib/utils";

/**
 * Small "i" button next to a study direction (master) that opens a dialog with
 * the master's `description` (set in /admin/masters). Renders nothing when the
 * master has no description. `type="button"` and the stopped click keep it from
 * submitting a surrounding form or toggling the option it sits next to.
 *
 * Sanitising: server components (/our-students) sanitise with the shared
 * policy in `lib/study-direction-description.ts` and pass `htmlIsSanitised`.
 * Client forms (FormFieldRenderer) cannot, so the dialog sanitises in the
 * browser -- but DOMPurify is loaded with a dynamic import() when the dialog
 * opens, never statically: a static import would ship it in every route that
 * renders this button, prop or no prop, and /our-students was deliberately
 * rid of it (see the comment in that page).
 */
export function StudyDirectionInfoButton({
  name,
  description,
  htmlIsSanitised = false,
  className,
}: {
  name: string;
  description?: string | null;
  /** `description` was already sanitised with `sanitizeStudyDirectionDescription` on the server. */
  htmlIsSanitised?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  // Keyed by the source text so a changed description is never shown stale.
  const [clientHtml, setClientHtml] = useState<{ source: string; html: string } | null>(null);

  useEffect(() => {
    if (!open || htmlIsSanitised || !description || clientHtml?.source === description) return;
    let cancelled = false;
    import("isomorphic-dompurify").then(({ default: DOMPurify }) => {
      if (cancelled) return;
      setClientHtml({ source: description, html: sanitizeStudyDirectionDescription(DOMPurify, description) });
    });
    return () => {
      cancelled = true;
    };
  }, [open, htmlIsSanitised, description, clientHtml]);

  if (!description || !description.trim()) return null;

  const html = htmlIsSanitised
    ? description
    : clientHtml?.source === description
      ? clientHtml.html
      : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn("size-7 shrink-0 text-muted-foreground hover:text-foreground", className)}
          aria-label={`More about ${name}`}
          title={`More about ${name}`}
          onClick={(e) => e.stopPropagation()}
        >
          <Info className="size-4" aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription className="sr-only">
            About the study direction {name}
          </DialogDescription>
        </DialogHeader>
        {/* Empty for the moment it takes to load the sanitiser on a form's first open. */}
        <div
          className="prose prose-sm max-w-none text-neutral-700 min-h-5"
          dangerouslySetInnerHTML={{ __html: html ?? "" }}
        />
      </DialogContent>
    </Dialog>
  );
}
