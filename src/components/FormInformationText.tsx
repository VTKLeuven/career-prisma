import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/**
 * What an information block may contain. Images are left out on purpose; any
 * other element (a GFM table, say) is unwrapped to its text.
 */
const ALLOWED_ELEMENTS = [
  "p", "br", "strong", "em", "del", "a", "ul", "ol", "li",
  "blockquote", "code", "pre", "hr", "h1", "h2", "h3", "h4",
];

/** A bare e-mail address written as a link target: `[mail us](jobs@vtk.be)`. */
const EMAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;

/**
 * react-markdown's default transform already empties unsafe URLs
 * (`javascript:` and every scheme other than http(s), mailto and a few
 * harmless ones). On top of that, a target written without a scheme
 * (`[site](vtk.be)`) means a web address, not a path on this site.
 */
function linkUrl(url: string): string {
  const safe = defaultUrlTransform(url);
  if (!safe || /^[a-z][a-z0-9+.-]*:/i.test(safe) || /^[/#?]/.test(safe)) return safe;
  return EMAIL.test(safe) ? `mailto:${safe}` : `https://${safe}`;
}

const components: Components = {
  // A new tab, so following a link never loses a half-filled form. A link
  // whose URL was refused is left as its text, not an empty href.
  a: ({ href, children }) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <>{children}</>
    ),
};

/**
 * The content of an `information` form field (BR-70): Markdown an admin wrote
 * in the form builder, shown to the people filling in the form.
 *
 * Raw HTML in the Markdown is never rendered, so the text needs no sanitiser.
 * GFM turns bare web and e-mail addresses into links, and remark-breaks makes
 * a single Enter a line break, as admins expect from a plain textarea.
 */
export function FormInformationText({ markdown, className }: { markdown?: string | null; className?: string }) {
  if (!markdown || !markdown.trim()) return null;

  return (
    <div className={cn("prose prose-sm max-w-none text-neutral-700 min-h-5", className)}>
      <Markdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        allowedElements={ALLOWED_ELEMENTS}
        unwrapDisallowed
        urlTransform={linkUrl}
        components={components}
      >
        {markdown}
      </Markdown>
    </div>
  );
}
