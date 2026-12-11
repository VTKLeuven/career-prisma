"use client";

import * as React from "react";
import { Bold, Heading, Italic, Link2, List, ListOrdered, Quote } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FormInformationText } from "@/components/FormInformationText";
import { cn } from "@/lib/utils";

type Selection = { start: number; end: number };

/** Any list or quote marker at the start of a line. */
const LINE_MARKER = /^(?:[-*+] |\d+\. |> )/;
const HEADING_MARKER = /^#{1,6} /;

/**
 * A plain textarea with a toolbar that writes Markdown, in the spirit of
 * GitHub's comment box (and the MarkdownEditor of vtk-website-new): the buttons
 * put `**`, `_`, `[](…)`, `- ` … around or in front of the selection, and a
 * second press takes them off again. Ctrl/⌘+B, I and K do the same as the
 * buttons, and Enter on a list line continues the list.
 *
 * Edits go through `document.execCommand("insertText")` so they land on the
 * textarea's own undo stack (Ctrl+Z undoes a button press); where a browser
 * refuses that, the new text is set through `onChange` instead.
 */
export function MarkdownEditor({
  value,
  onChange,
  id,
  placeholder,
  rows = 6,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  rows?: number;
}) {
  const [mode, setMode] = React.useState<"write" | "preview">("write");
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  /** Replaces [from, to) with `text`, then selects `select` (absolute offsets in the new value). */
  const replaceRange = (from: number, to: number, text: string, select: Selection) => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.focus();
    ta.setSelectionRange(from, to);
    const inserted = text
      ? document.execCommand?.("insertText", false, text)
      : from === to || document.execCommand?.("delete");
    if (!inserted) {
      onChange(ta.value.slice(0, from) + text + ta.value.slice(to));
    }
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(select.start, select.end);
    });
  };

  /** Wraps the selection (or a placeholder word) in `marker`, or unwraps it when it already is. */
  const toggleWrap = (marker: string, fallback: string) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const { selectionStart: start, selectionEnd: end, value: text } = ta;
    const m = marker.length;
    const selected = text.slice(start, end);

    // Already wrapped, with the markers just outside the selection: take them off.
    if (text.slice(start - m, start) === marker && text.slice(end, end + m) === marker) {
      replaceRange(start - m, end + m, selected, { start: start - m, end: end - m });
      return;
    }
    // Already wrapped, with the markers inside the selection.
    if (selected.length >= 2 * m && selected.startsWith(marker) && selected.endsWith(marker)) {
      const inner = selected.slice(m, -m);
      replaceRange(start, end, inner, { start, end: start + inner.length });
      return;
    }
    // `**word **` is not bold: spaces at the edges of the selection stay outside the markers.
    const lead = selected.match(/^\s*/)![0];
    const trail = selected.trim() ? selected.match(/\s*$/)![0] : "";
    const inner = selected.trim() || fallback;
    const from = start + lead.length;
    replaceRange(from, end - trail.length, marker + inner + marker, { start: from + m, end: from + m + inner.length });
  };

  /**
   * Puts a marker in front of every selected line. When every line already has
   * this kind of marker it is taken off instead; another marker of the same
   * family (a numbered line when making bullets) is replaced, not stacked.
   */
  const toggleLinePrefix = (
    prefix: (index: number) => string,
    isThisKind: RegExp,
    family: RegExp,
  ) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const { selectionStart, selectionEnd, value: text } = ta;
    const lineStart = text.lastIndexOf("\n", selectionStart - 1) + 1;
    const nextBreak = text.indexOf("\n", selectionEnd);
    const lineEnd = nextBreak === -1 ? text.length : nextBreak;
    const lines = text.slice(lineStart, lineEnd).split("\n");
    const remove = lines.every((line) => isThisKind.test(line));
    const next = lines
      .map((line, i) => (remove ? line.replace(family, "") : prefix(i) + line.replace(family, "")))
      .join("\n");
    const cursor = lineStart + next.length;
    // A single empty line gets the cursor after its new marker, ready to type.
    const select = selectionStart === selectionEnd && lines.length === 1 ? { start: cursor, end: cursor } : { start: lineStart, end: cursor };
    replaceRange(lineStart, lineEnd, next, select);
  };

  const insertLink = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const { selectionStart: start, selectionEnd: end, value: text } = ta;
    const selected = text.slice(start, end);
    if (/^(https?:\/\/|www\.)\S+$/i.test(selected.trim())) {
      // A selected address becomes the target; the link text is selected to type over.
      const label = "link text";
      replaceRange(start, end, `[${label}](${selected.trim()})`, { start: start + 1, end: start + 1 + label.length });
      return;
    }
    const label = selected || "link text";
    const urlStart = start + label.length + 3;
    replaceRange(start, end, `[${label}](https://)`, { start: urlStart, end: urlStart + "https://".length });
  };

  const actions = {
    heading: () => toggleLinePrefix(() => "### ", /^### /, HEADING_MARKER),
    bold: () => toggleWrap("**", "bold text"),
    italic: () => toggleWrap("_", "italic text"),
    link: insertLink,
    bullets: () => toggleLinePrefix(() => "- ", /^[-*+] /, LINE_MARKER),
    numbers: () => toggleLinePrefix((i) => `${i + 1}. `, /^\d+\. /, LINE_MARKER),
    quote: () => toggleLinePrefix(() => "> ", /^> /, LINE_MARKER),
  };

  /** Enter on a list or quote line starts the next item; on an empty item it ends the list. */
  const continueList = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = event.currentTarget;
    const { selectionStart: start, selectionEnd: end, value: text } = ta;
    if (start !== end) return;
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const line = text.slice(lineStart, start);
    const match = /^(\s*)([-*+] |(\d+)\. |> )(.*)$/.exec(line);
    if (!match) return;
    event.preventDefault();
    const [, indent, marker, number, content] = match;
    if (!content.trim()) {
      replaceRange(lineStart, start, "", { start: lineStart, end: lineStart });
      return;
    }
    const nextMarker = number ? `${Number(number) + 1}. ` : marker;
    const insert = `\n${indent}${nextMarker}`;
    replaceRange(start, start, insert, { start: start + insert.length, end: start + insert.length });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      const action = { b: actions.bold, i: actions.italic, k: actions.link }[event.key.toLowerCase()];
      if (action) {
        event.preventDefault();
        action();
      }
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.altKey) continueList(event);
  };

  return (
    <div className="overflow-hidden rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring/50">
      <div className="flex flex-wrap items-center gap-1 border-b bg-muted/40 p-1">
        <div className="mr-1 flex rounded-md border bg-background p-0.5" role="tablist">
          <ModeTab active={mode === "write"} onClick={() => setMode("write")}>
            Write
          </ModeTab>
          <ModeTab active={mode === "preview"} onClick={() => setMode("preview")}>
            Preview
          </ModeTab>
        </div>
        {mode === "write" && (
          <>
            <ToolbarButton label="Heading" onClick={actions.heading}>
              <Heading className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Bold (Ctrl+B)" onClick={actions.bold}>
              <Bold className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Italic (Ctrl+I)" onClick={actions.italic}>
              <Italic className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Link (Ctrl+K)" onClick={actions.link}>
              <Link2 className="h-4 w-4" />
            </ToolbarButton>
            <span className="mx-1 h-5 w-px bg-border" aria-hidden />
            <ToolbarButton label="Bullet list" onClick={actions.bullets}>
              <List className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Numbered list" onClick={actions.numbers}>
              <ListOrdered className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Quote" onClick={actions.quote}>
              <Quote className="h-4 w-4" />
            </ToolbarButton>
          </>
        )}
      </div>
      {mode === "write" ? (
        <textarea
          ref={textareaRef}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          rows={rows}
          placeholder={placeholder}
          spellCheck
          className="block w-full resize-y bg-background px-3 py-2 font-mono text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
        />
      ) : (
        <div className="px-3 py-2" style={{ minHeight: `${rows * 1.625 + 1}rem` }}>
          {value.trim() ? (
            <FormInformationText markdown={value} />
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
          )}
        </div>
      )}
    </div>
  );
}

function ModeTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "rounded px-2.5 py-0.5 text-xs font-medium transition-colors",
        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function ToolbarButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title={label} aria-label={label} onClick={onClick}>
      {children}
    </Button>
  );
}
