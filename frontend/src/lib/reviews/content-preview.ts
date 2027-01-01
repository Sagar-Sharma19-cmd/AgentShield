/**
 * "What will be sent" (V17): turns the gateway's redacted preview into what the approver reads. Everything is plain
 * text: nothing here produces HTML or Markdown. Pure; tested in content-preview.test.ts.
 */
import type { ArgumentsPreview } from "@/types/api";

export type TextSegment =
  | { kind: "text"; text: string }
  /** Something a reader would not see: a label such as "U+200B" or "40 blank lines". */
  | { kind: "hidden"; label: string };

/** Runs of blank lines or spaces this long are replaced by their count, so they cannot push text out of sight. */
const MANY_BLANK_LINES = 4;
const MANY_SPACES = 20;

/**
 * Invisible or look-alike characters: controls, format characters, unassigned and private-use code points, line and
 * paragraph separators, default-ignorable characters, the blank Braille pattern, and every space except the normal one.
 * Line feed and tab are kept as they are.
 */
const INVISIBLE =
  /(?![\n\t ])[\p{Cc}\p{Cf}\p{Cn}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Zs}\p{Default_Ignorable_Code_Point}\u2800]/u;
const TOKENS = new RegExp(
  `(?<lines>\\n(?:[ \\t]*\\n){${MANY_BLANK_LINES},})|(?<spaces>[ \\t]{${MANY_SPACES},})|(?<invisible>${INVISIBLE.source})\\k<invisible>*`,
  "gu",
);

function codePointLabel(character: string): string {
  return `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
}

/** Splits a value into text to show as it is and markers for what would be invisible. */
export function visibleSegments(value: string): TextSegment[] {
  const text = value.replace(/\r\n/g, "\n");
  const segments: TextSegment[] = [];
  const push = (part: string) => {
    if (part === "") return;
    const last = segments[segments.length - 1];
    if (last?.kind === "text") last.text += part;
    else segments.push({ kind: "text", text: part });
  };
  let cursor = 0;
  for (const match of text.matchAll(TOKENS)) {
    push(text.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    const { lines, invisible } = match.groups ?? {};
    if (lines !== undefined) {
      push("\n");
      segments.push({ kind: "hidden", label: `${lines.split("\n").length - 2} blank lines` });
      push("\n");
    } else if (invisible !== undefined) {
      const count = match[0].length / invisible.length;
      segments.push({ kind: "hidden", label: count > 1 ? `${codePointLabel(invisible)} ×${count}` : codePointLabel(invisible) });
    } else {
      segments.push({ kind: "hidden", label: `${match[0].length} spaces` });
    }
  }
  push(text.slice(cursor));
  return segments;
}

export function hasHiddenCharacters(segments: readonly TextSegment[]): boolean {
  return segments.some((segment) => segment.kind === "hidden");
}

const plural = (count: number, one: string, many: string) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/**
 * Why the approver is not seeing everything, or null when they are. Shown above the content and again in every dialog
 * that approves the request.
 */
export function previewWarning(preview: ArgumentsPreview | null | undefined): string | null {
  if (!preview) {
    return "No preview was recorded for this review. Check what the agent wants to send before you approve it.";
  }
  switch (preview.status) {
    case "UNAVAILABLE":
      return "The preview is unavailable: it could not be built. Check what the agent wants to send before you approve it.";
    case "DISABLED":
      return "Content previews were switched off when this review was created. Check what the agent wants to send before you approve it.";
    case "NO_ARGUMENTS":
      return null;
    case "AVAILABLE": {
      if (!preview.truncated) return null;
      const values =
        preview.hiddenEntries > 0 ? `, including ${plural(preview.hiddenEntries, "whole value", "whole values")} left out` : "";
      return `Not everything is shown: ${plural(preview.hiddenCharacters, "character is", "characters are")} hidden${values}. Approving also approves the hidden part.`;
    }
  }
}

/** Long values scroll in their own box; this says so and how long they are. Null for a short value. Counts lines as shown. */
export function longTextNote(text: string): string | null {
  const lines = visibleSegments(text).reduce((sum, part) => sum + (part.kind === "text" ? part.text.split("\n").length - 1 : 0), 1);
  if (text.length <= 1_500 && lines <= 25) return null;
  return `Long text: ${plural(text.length, "character", "characters")}, ${plural(lines, "line", "lines")}. Scroll to read it.`;
}
