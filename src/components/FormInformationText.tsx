"use client";

import { useEffect, useState } from "react";
import { sanitizeStudyDirectionDescription } from "@/lib/study-direction-description";
import { cn } from "@/lib/utils";

/** A web address in running text. Only http(s): the scheme is part of the match. */
const BARE_URL = /https?:\/\/[^\s<>"]+/g;

/**
 * Turns web addresses written as plain text into links, for text that did not
 * come through the editor's autolink (a description kept when an admin
 * switched a question to an information field, say). Runs in the browser on
 * already sanitised HTML; it only adds `<a>`s whose href is the matched
 * http(s) address, so it cannot introduce another scheme.
 */
function linkifyBareUrls(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest("a")) textNodes.push(node as Text);
  }
  for (const node of textNodes) {
    const text = node.data;
    const parts = document.createDocumentFragment();
    let last = 0;
    for (const match of text.matchAll(BARE_URL)) {
      // Punctuation closing a sentence is not part of the address.
      const url = match[0].replace(/[.,;:!?)\]]+$/, "");
      const start = match.index;
      parts.append(text.slice(last, start));
      const a = document.createElement("a");
      a.href = url;
      a.textContent = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      parts.append(a);
      last = start + url.length;
    }
    if (last === 0) continue;
    parts.append(text.slice(last));
    node.replaceWith(parts);
  }
  return template.innerHTML;
}

/**
 * The content of an `information` form field (BR-70): rich text an admin wrote
 * in the form builder, with links, shown to the people filling in the form.
 *
 * It goes through the same policy as a master's description
 * (`lib/study-direction-description.ts`), which fits for the same reason: it
 * is read in the middle of a form, so only harmless formatting and `href`
 * survive, DOMPurify drops `javascript:` and other unsafe URLs, and every link
 * opens in a new tab so following it never loses a half-filled form.
 *
 * DOMPurify is loaded with a dynamic import(), as in StudyDirectionInfoButton,
 * so it only ships to forms that have an information field. Until it has
 * loaded (and during server rendering) nothing is shown: unsanitised HTML is
 * never put in the page.
 */
export function FormInformationText({ html, className }: { html?: string | null; className?: string }) {
  // Keyed by the source text so an edit in the builder preview is never shown stale.
  const [sanitised, setSanitised] = useState<{ source: string; html: string } | null>(null);

  useEffect(() => {
    if (!html || sanitised?.source === html) return;
    let cancelled = false;
    import("isomorphic-dompurify").then(({ default: DOMPurify }) => {
      if (cancelled) return;
      setSanitised({ source: html, html: linkifyBareUrls(sanitizeStudyDirectionDescription(DOMPurify, html)) });
    });
    return () => {
      cancelled = true;
    };
  }, [html, sanitised]);

  if (!html || !html.trim()) return null;

  return (
    <div
      className={cn("prose prose-sm max-w-none text-neutral-700 min-h-5", className)}
      dangerouslySetInnerHTML={{ __html: sanitised?.source === html ? sanitised.html : "" }}
    />
  );
}
