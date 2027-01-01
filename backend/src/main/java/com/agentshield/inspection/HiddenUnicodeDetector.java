package com.agentshield.inspection;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Characters that hide text from a human reader: Unicode tag characters (U+E0000-U+E007F, invisible, used to
 * smuggle instructions to a model) and bidirectional override/isolate controls (U+202A-U+202E, U+2066-U+2069,
 * which reorder what is displayed). PROMPT_INJECTION.
 */
public class HiddenUnicodeDetector implements Detector {

    static final String BIDI_TYPE = "BIDI_CONTROL";
    static final Pattern TAGS = Pattern.compile("[\\x{E0000}-\\x{E007F}]{1,4096}");
    static final Pattern BIDI = Pattern.compile("[\\x{202A}-\\x{202E}\\x{2066}-\\x{2069}]{1,4096}");

    /** A regular expression character class without readable text, such as one that strips hidden characters. */
    private static final Pattern CHARACTER_CLASS = Pattern.compile(
            "\\[(?:\\\\[xX][0-9a-fA-F]{2}|\\\\[A-Za-z]|[^\\[\\]\\\\\\p{L}\\p{N} ]|\\\\){1,200}+\\]");

    /**
     * The spans of character classes, in order. A bidirectional control written as an escape inside one is source code,
     * not hidden text. Used for text seen through escape sequences only.
     */
    static List<int[]> characterClasses(String text) {
        List<int[]> classes = new ArrayList<>();
        Matcher matcher = CHARACTER_CLASS.matcher(text);
        while (matcher.find()) {
            classes.add(new int[] {matcher.start(), matcher.end()});
        }
        return classes;
    }

    @Override
    public String name() {
        return "hidden-unicode";
    }

    @Override
    public FindingCategory category() {
        return FindingCategory.PROMPT_INJECTION;
    }

    @Override
    public List<Detection> detect(String text, String key) {
        List<Detection> found = new ArrayList<>();
        collect(TAGS.matcher(text), "UNICODE_TAG_CHARACTERS", found);
        collect(BIDI.matcher(text), BIDI_TYPE, found);
        return found;
    }

    private static void collect(Matcher matcher, String type, List<Detection> found) {
        while (matcher.find()) {
            found.add(new Detection(type, matcher.start(), matcher.end()));
        }
    }
}
