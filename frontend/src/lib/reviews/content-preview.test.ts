import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContentPreview } from "@/components/reviews/content-preview";
import type { ArgumentsPreview } from "@/types/api";
import { longTextNote, previewWarning, visibleSegments } from "./content-preview";

const preview = (overrides: Partial<ArgumentsPreview> = {}): ArgumentsPreview => ({
  status: "AVAILABLE",
  entries: [{ path: "title", text: "Demo issue", hiddenCharacters: 0 }],
  truncated: false,
  hiddenCharacters: 0,
  hiddenEntries: 0,
  ...overrides,
});
const value = (text: string) => preview({ entries: [{ path: "body", text, hiddenCharacters: 0 }] });
const render = (p: ArgumentsPreview | null | undefined) => renderToStaticMarkup(createElement(ContentPreview, { preview: p }));
const shown = (text: string) => visibleSegments(text).map((s) => (s.kind === "text" ? s.text : `<${s.label}>`)).join("");

describe("visibleSegments", () => {
  it("keeps ordinary text, including accents, emoji, tabs and line breaks", () => {
    for (const text of ["", "Héllo 你好 مرحبا", "a\tb\nc\n\nd", "\u{1F600}"]) expect(shown(text)).toBe(text);
    expect(shown("a\r\nb")).toBe("a\nb");
  });

  it("marks zero-width, bidirectional, control, tag and filler characters and unusual spaces", () => {
    expect(shown("a\u200Bb")).toBe("a<U+200B>b");
    expect(shown("a\u200B\u200B\u200Bb")).toBe("a<U+200B ×3>b");
    for (const [character, label] of [
      ["\u202E", "U+202E"], ["\u2066", "U+2066"], ["\u0007", "U+0007"], ["\r", "U+000D"], ["\u00A0", "U+00A0"], ["\u00AD", "U+00AD"],
      ["\u3164", "U+3164"], ["\u2800", "U+2800"], ["\u{E0041}", "U+E0041"], ["\uFE0F", "U+FE0F"], ["\u2028", "U+2028"], ["\uFEFF", "U+FEFF"],
    ]) {
      expect(shown(`x${character}y`)).toBe(`x<${label}>y`);
    }
    expect(shown("\u{E0041}\u{E0041}")).toBe("<U+E0041 ×2>");
  });

  it("replaces long gaps by their size, so they cannot push text out of sight", () => {
    expect(shown(`top${"\n".repeat(41)}evil`)).toBe("top\n<40 blank lines>\nevil");
    expect(shown(`top${"\n  \t".repeat(30)}\nevil`)).toBe("top\n<30 blank lines>\nevil");
    expect(shown(`top${" ".repeat(300)}evil`)).toBe("top<300 spaces>evil");
  });
});

describe("previewWarning", () => {
  it("is silent only when everything is shown or there was nothing to send", () => {
    expect(previewWarning(preview())).toBeNull();
    expect(previewWarning(preview({ status: "NO_ARGUMENTS", entries: [] }))).toBeNull();
    expect(previewWarning(null)).toMatch(/No preview was recorded/);
    expect(previewWarning(undefined)).toMatch(/No preview was recorded/);
    expect(previewWarning(preview({ status: "UNAVAILABLE", entries: [] }))).toMatch(/unavailable/);
    expect(previewWarning(preview({ status: "DISABLED", entries: [] }))).toMatch(/switched off/);
  });

  it("says how much is hidden", () => {
    expect(previewWarning(preview({ truncated: true, hiddenCharacters: 12345, hiddenEntries: 2 }))).toBe(
      "Not everything is shown: 12,345 characters are hidden, including 2 whole values left out. Approving also approves the hidden part.",
    );
    expect(previewWarning(preview({ truncated: true, hiddenCharacters: 1 }))).toContain("1 character is hidden.");
  });
});

describe("ContentPreview", () => {
  it("renders agent text as text only: no HTML, Markdown or links", () => {
    const html = render(value('<img src=x onerror=alert(1)> **bold** [click](https://evil.example) <script>x</script>'));
    expect(html).not.toMatch(/<img|<script|<a |<strong|<b>/);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; **bold** [click](https://evil.example)");
    expect(render(preview({ entries: [{ path: '["<b>x</b>"]', text: "v", hiddenCharacters: 0 }] }))).not.toContain("<b>");
  });

  it("marks hidden characters in values and names, with a sentence and not only colour", () => {
    const html = render(value("pay\u200Bload"));
    expect(html).toContain("⟨U+200B⟩");
    expect(html).toContain("marked with");
    expect(render(preview({ entries: [{ path: "ti\u200Btle", text: "v", hiddenCharacters: 0 }] }))).toContain("⟨U+200B⟩");
  });

  it("shows the warning and where the text was cut", () => {
    const html = render(preview({ truncated: true, hiddenCharacters: 1500, entries: [{ path: "body", text: "abc", hiddenCharacters: 1500 }] }));
    expect(html).toContain("Not everything is shown");
    expect(html).toContain("1,500 more characters not shown");
    expect(html).toContain("<svg");
  });

  it("handles no arguments, an older review and an empty value", () => {
    expect(render(preview({ status: "NO_ARGUMENTS", entries: [] }))).toContain("sent no arguments");
    expect(render(null)).toContain("No preview was recorded");
    expect(render(value(""))).toContain("(empty)");
  });

  it("puts long text in a keyboard-scrollable region that says how long it is, with all of it present", () => {
    expect(longTextNote("short")).toBeNull();
    // Collapsed blank lines are not there to scroll to.
    expect(longTextNote(`a${"\n".repeat(200)}b`)).toBeNull();
    const html = render(value(`${"line\n".repeat(60)}the end`));
    expect(html).toContain("61 lines. Scroll to read it.");
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("the end");
  });
});
