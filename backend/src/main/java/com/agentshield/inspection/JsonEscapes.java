package com.agentshield.inspection;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Text with its JSON escape sequences decoded, and where each decoded character came from.
 *
 * Tool output, and a file an agent writes, is often JSON, sometimes with more JSON inside a string. There the letter of an escape sequence touches
 * the next word (backslash, n, "Ignore all ..."), so a detector's word boundary fails, and escaped white space, quotes
 * or hidden characters do not look like themselves. Detectors therefore also run over the decoded text, once for each
 * nesting level. This is additional: the original text is always scanned as well, and no pattern is loosened.
 *
 * The text is not parsed, because output can mix JSON with plain text. A backslash sequence that is no JSON escape stays
 * as it is. In a plain Windows path the start of "\new" is decoded too; that alone matches nothing, a complete phrase or
 * secret would have to follow.
 *
 * Each view is one linear pass and never longer than the one before.
 */
final class JsonEscapes {

    /** Nesting levels decoded. Text escaped more often than this is only scanned as it is. */
    static final int MAX_LEVELS = 5;

    /** The decoded text. */
    private final String text;
    /** For each decoded character, where it starts in the original; one more entry holds the original's length. */
    private final int[] starts;
    /** Whether the last pass produced the character from an escape sequence. Null for the original text. */
    private final boolean[] decoded;

    private JsonEscapes(String text, int[] starts, boolean[] decoded) {
        this.text = text;
        this.starts = starts;
        this.decoded = decoded;
    }

    /** One view per nesting level, the outermost first. Empty when the text has no escape sequence. */
    static List<JsonEscapes> views(String original) {
        if (original.indexOf('\\') < 0) {
            return List.of();
        }
        List<JsonEscapes> views = new ArrayList<>();
        JsonEscapes view = new JsonEscapes(original, null, null);
        while (views.size() < MAX_LEVELS && (view = view.decode()) != null) {
            views.add(view);
        }
        return views;
    }

    String text() {
        return text;
    }

    /**
     * What a detector finds in this view, as spans of this view. Decoding also turns string literals in source code into
     * text, so two things that only look like a finding there are left out: a password or token whose value is a
     * placeholder or a regular expression, and a bidirectional control in a regular expression's character class.
     */
    List<Detection> detect(Detector detector, String key) {
        List<Detection> found = detector.detect(text, key);
        if (found.isEmpty()) {
            return found;
        }
        boolean bidi = found.stream().anyMatch(match -> match.type().equals(HiddenUnicodeDetector.BIDI_TYPE));
        List<int[]> classes = bidi ? HiddenUnicodeDetector.characterClasses(text) : List.of();
        List<Detection> kept = new ArrayList<>(found.size());
        int next = 0;
        for (Detection match : found) {
            if (match.type().equals(GenericSecretDetector.TYPE)
                    && GenericSecretDetector.isTemplate(text.substring(match.start(), match.end()))) {
                continue;
            }
            if (match.type().equals(HiddenUnicodeDetector.BIDI_TYPE)) {
                while (next < classes.size() && classes.get(next)[1] <= match.start()) {
                    next++;
                }
                if (next < classes.size() && classes.get(next)[0] < match.start()) {
                    continue;
                }
            }
            kept.add(match);
        }
        return kept;
    }

    /** A detection in this view as a span of the original text. It always covers whole escape sequences. */
    Detection inOriginal(Detection found) {
        return new Detection(found.type(), starts[found.start()], starts[found.end()]);
    }

    /**
     * Moves the ends of a span of the original text that lie inside an escape sequence of this view, so that replacing
     * the span leaves valid JSON. An escaped quote at the end is left out (it delimits the value); anything else is
     * taken in completely.
     */
    Detection align(Detection span) {
        int first = Arrays.binarySearch(starts, span.start());
        int start = first >= 0 ? span.start() : starts[-first - 2];
        int last = Arrays.binarySearch(starts, span.end());
        int end = span.end();
        if (last < 0) {
            int inside = -last - 2;
            end = text.charAt(inside) == '"' && starts[inside] > start ? starts[inside] : starts[inside + 1];
        }
        return start == span.start() && end == span.end() ? span : new Detection(span.type(), start, end);
    }

    private int start(int index) {
        return starts == null ? index : starts[index];
    }

    /** The next view, or null when nothing was left to decode. */
    private JsonEscapes decode() {
        int length = text.length();
        StringBuilder out = new StringBuilder(length);
        int[] outStarts = new int[length + 1];
        boolean[] outDecoded = new boolean[length];
        boolean any = false;
        int i = 0;
        while (i < length) {
            int size = out.length();
            outStarts[size] = start(i);
            char c = text.charAt(i);
            int consumed = 1;
            if (c == '\\' && i + 1 < length) {
                char kind = text.charAt(i + 1);
                int unit = switch (kind) {
                    case 'n' -> '\n';
                    case 'r' -> '\r';
                    case 't' -> '\t';
                    case 'f' -> '\f';
                    case 'b' -> '\b';
                    case '/', '\\' -> kind;
                    // A quote that was not escaped one level further out ends that level's string: it is not escaped here.
                    case '"' -> decoded == null || decoded[i + 1] ? '"' : -1;
                    case 'u' -> hexUnit(text, i + 1);
                    default -> -1;
                };
                if (unit >= 0) {
                    c = kind == 'u' ? plainSpace((char) unit) : (char) unit;
                    consumed = kind == 'u' ? 6 : 2;
                    outDecoded[size] = true;
                    any = true;
                }
            }
            out.append(c);
            i += consumed;
        }
        if (!any) {
            return null;
        }
        int size = out.length();
        outStarts[size] = start(length);
        return new JsonEscapes(out.toString(), Arrays.copyOf(outStarts, size + 1), Arrays.copyOf(outDecoded, size));
    }

    /** Unicode white space that was written as an escape, as the plain space or line break the patterns know. */
    private static char plainSpace(char c) {
        if (c == '\u0085' || c == '\u2028' || c == '\u2029') {
            return '\n';
        }
        return Character.isSpaceChar(c) ? ' ' : c;
    }

    /** The UTF-16 unit of "u" and four hex digits at {@code index}, or -1. */
    static int hexUnit(String text, int index) {
        if (index + 5 > text.length() || text.charAt(index) != 'u') {
            return -1;
        }
        int unit = 0;
        for (int i = index + 1; i < index + 5; i++) {
            char c = text.charAt(i);
            int digit = c < 128 ? Character.digit(c, 16) : -1;
            if (digit < 0) {
                return -1;
            }
            unit = unit * 16 + digit;
        }
        return unit;
    }
}
