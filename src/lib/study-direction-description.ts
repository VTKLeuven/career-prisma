// No "server-only" and no DOMPurify import: this module is shared by the
// /our-students server component and the client-side StudyDirectionInfoButton,
// so the policy for a master's `description` is written once and cannot drift.
// Each caller brings its own DOMPurify (the server imports it; the client
// loads it lazily), which keeps the library out of bundles that never need it.

/**
 * A deliberate superset of what the admin rich-text editor emits today: it also allows harmless tags the narrowed
 * editor no longer produces (`blockquote`, `code`, `pre`, `hr`), so text authored before that still renders.
 * Anything else is dropped rather than rendered.
 */
export const STUDY_DIRECTION_DESCRIPTION_ALLOWED_TAGS = [
  "p", "br", "strong", "b", "em", "i", "u", "s",
  "ul", "ol", "li", "a", "blockquote", "code", "pre", "hr", "span",
];

export const STUDY_DIRECTION_DESCRIPTION_ALLOWED_ATTR = ["href"];

/** The part of DOMPurify (browser or isomorphic) this module needs. */
type Purifier = {
  sanitize(
    html: string,
    cfg: { ALLOWED_TAGS: string[]; ALLOWED_ATTR: string[]; RETURN_DOM_FRAGMENT: true },
  ): DocumentFragment;
};

/**
 * Sanitises a master's `description` for the info dialog. Links open in a new
 * tab so a company reading the explanation never navigates away from a
 * half-filled form; `target`/`rel` are set after sanitising, so they are the
 * only values those attributes can have.
 */
export function sanitizeStudyDirectionDescription(purifier: Purifier, html: string): string {
  const fragment = purifier.sanitize(html, {
    ALLOWED_TAGS: STUDY_DIRECTION_DESCRIPTION_ALLOWED_TAGS,
    ALLOWED_ATTR: STUDY_DIRECTION_DESCRIPTION_ALLOWED_ATTR,
    RETURN_DOM_FRAGMENT: true,
  });
  fragment.querySelectorAll("a").forEach((a) => {
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  });
  const container = fragment.ownerDocument.createElement("div");
  container.appendChild(fragment);
  return container.innerHTML;
}
