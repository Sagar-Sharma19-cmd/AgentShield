package com.agentshield.alerts;

import com.agentshield.inspection.ContentInspector;
import com.agentshield.inspection.TextInspection;

/**
 * Makes agent-supplied text safe to put into an alert: redacted, on one line, short, and with every invisible character
 * shown as a mark such as {@code [U+202E]}.
 *
 * Every detector runs, including ones switched off for decisions with agentshield.inspection.*: those switches change
 * what is held or denied, never what may be sent to an outside service. Redaction comes before shortening, so a cut
 * cannot leave half of a value undetected.
 */
final class AlertText {

    private static final ContentInspector REDACTOR = new ContentInspector(true, ContentInspector.allDetectors());

    private AlertText() {
    }

    static String clean(String text, int maxLength) {
        if (text == null || text.isBlank()) {
            return "-";
        }
        String redacted = REDACTOR.inspectText(text, "alert").redactedContent();
        // A secret split by invisible characters matches no pattern until they are gone.
        String joined = withoutInvisible(redacted);
        if (!joined.equals(redacted)) {
            TextInspection again = REDACTOR.inspectText(joined, "alert");
            if (again.totalFindings() > 0) {
                redacted = "[invisible characters removed] " + again.redactedContent();
            }
        }
        return oneLine(redacted, maxLength);
    }

    /**
     * Line breaks, control characters and invisible or direction-changing characters become marks, so the text can
     * neither hide something, add a mail header nor forge another line of the message. Spaces are collapsed.
     */
    static String oneLine(String text, int maxLength) {
        StringBuilder out = new StringBuilder(Math.min(text.length(), maxLength + 2));
        int count = 0;
        for (int i = 0; i < text.length(); ) {
            int c = text.codePointAt(i);
            i += Character.charCount(c);
            String next;
            if (c == '\t' || Character.isSpaceChar(c) && !isInvisible(c)) {
                if (out.isEmpty() || out.charAt(out.length() - 1) == ' ') {
                    continue;
                }
                next = " ";
            } else {
                next = isInvisible(c) ? String.format("[U+%04X]", c) : Character.toString(c);
            }
            count += next.codePointCount(0, next.length());
            if (count > maxLength) {
                return out.toString().stripTrailing() + "…";
            }
            out.append(next);
        }
        String result = out.toString().stripTrailing();
        return result.isEmpty() ? "-" : result;
    }

    private static String withoutInvisible(String text) {
        StringBuilder out = new StringBuilder(text.length());
        text.codePoints().filter(c -> !isInvisible(c)).forEach(out::appendCodePoint);
        return out.toString();
    }

    private static boolean isInvisible(int c) {
        if (c == '\t') {
            return false;
        }
        return switch (Character.getType(c)) {
            case Character.CONTROL, Character.FORMAT, Character.LINE_SEPARATOR, Character.PARAGRAPH_SEPARATOR,
                    Character.SURROGATE, Character.PRIVATE_USE, Character.UNASSIGNED -> true;
            // Letters, marks and symbols that are drawn as nothing: fillers, joiners, the blank Braille pattern and
            // variation selectors (which can carry hidden bytes).
            default -> c == 0x034F || c == 0x115F || c == 0x1160 || c == 0x17B4 || c == 0x17B5 || c == 0x2800
                    || c == 0x3164 || c == 0xFFA0 || c >= 0x180B && c <= 0x180F || c >= 0xFE00 && c <= 0xFE0F
                    || c >= 0xE0000 && c <= 0xE0FFF;
        };
    }
}
