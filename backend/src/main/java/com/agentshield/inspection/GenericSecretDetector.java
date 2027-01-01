package com.agentshield.inspection;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A password, secret, API key or token assigned a value: inline ({@code password=...}, {@code "api_key": "..."}),
 * or as the value of a JSON field or command-line flag with such a name. The value must be at least 8 characters
 * with Shannon entropy of at least 3.5 bits per character, so placeholders such as "changeme" or "${TOKEN}" pass.
 * SECRET.
 */
public class GenericSecretDetector implements Detector {

    static final String TYPE = "GENERIC_SECRET";
    static final int MIN_LENGTH = 8;
    static final double MIN_ENTROPY = 3.5;
    private static final String NAMES = "(?:password|passwd|secret|api[_-]?key|token)";
    static final Pattern INLINE = Pattern.compile("(?i)(?<![A-Za-z0-9])(?:[A-Za-z0-9]{1,30}[_-])?" + NAMES
            + "(?![A-Za-z0-9])[\"']?[ \\t]{0,5}[:=][ \\t]{0,5}[\"']?([^\\s\"'`,;&]{8,256})");
    static final Pattern KEY = Pattern.compile("(?i)-{0,2}(?:[A-Za-z0-9]{1,30}[_-]){0,3}" + NAMES);

    @Override
    public String name() {
        return "generic-secret";
    }

    @Override
    public FindingCategory category() {
        return FindingCategory.SECRET;
    }

    @Override
    public List<Detection> detect(String text, String key) {
        List<Detection> found = new ArrayList<>();
        if (key != null && isSecretName(key)) {
            String value = text.trim();
            if (looksSecret(value)) {
                int start = text.indexOf(value);
                found.add(new Detection(TYPE, start, start + value.length()));
                return found;
            }
        }
        Matcher matcher = INLINE.matcher(text);
        while (matcher.find()) {
            if (looksSecret(matcher.group(1))) {
                found.add(new Detection(TYPE, matcher.start(1), matcher.end(1)));
            }
        }
        return found;
    }

    static boolean isSecretName(String key) {
        return key.length() <= 128 && KEY.matcher(key).matches();
    }

    private static final String CLASS = "\\[\\^?[^\\]]{0,60}?(?:a-z|A-Z|0-9|\\\\[wdsWDS])[^\\]]{0,60}+\\]?";
    private static final Pattern CHARACTER_CLASS = Pattern.compile(CLASS);
    /** Single letters and digits a real character class can list next to its ranges: [0-9xX], [0-9aeiou]. */
    private static final int MAX_SINGLES = 6;
    /** With this many of them, one that a range or another one already covers shows that it is not a real class. */
    private static final int MIN_SINGLES_WITH_REPEAT = 4;

    /** A name in a template or expression; a generated password mixes digits into the middle of a word instead. */
    private static final String REFERENCE = "(?:[A-Za-z_]{1,60}[0-9]{0,2}(?![A-Za-z0-9])[.:()\\[\\]-]{0,3}){1,12}+";
    private static final Pattern NO_LITERAL = Pattern.compile("(?:"
            // {name}, ${NAME}, {{ name }}, $(name), also cut off at a quote: {os.environ[
            + "[$#%@]?[{(]{1,3}" + REFERENCE + "[})]{0,3}"
            + "|\\$[A-Z_]{2,60}(?![A-Za-z0-9])|<[A-Za-z][A-Za-z_-]{0,60}>|%[sdv](?![A-Za-z0-9])"
            // a character class with a range or an escape, and its quantifier: [A-Za-z0-9_]{20. See hidesText.
            + "|" + CLASS + "(?:\\{[0-9]{0,4}\\}?)?"
            + "|\\\\[wdsbWDSB](?:\\{[0-9]{0,4}\\}?)?"
            + "|[^A-Za-z0-9])++");

    /**
     * True when the value is only made of placeholders, references and regular expression parts, as in the source code
     * {@code "\\npassword={settings.db_password}"}. Used for values seen through escape sequences only: those are mostly
     * string literals in source code. What the detector finds in the original text is not affected.
     */
    static boolean isTemplate(String value) {
        return value.chars().anyMatch(Character::isLetterOrDigit) && NO_LITERAL.matcher(value).matches()
                && !hidesText(value);
    }

    /**
     * True when the character classes in the value hold a text, as in {@code [0-9hunterTr0ub4dor3x]}: more single letters
     * and digits than a class lists, or some that are pointless there because a range already covers them. Runs such as
     * {@code abcdef} count as a range. All classes are counted together, so the text cannot be split over several.
     */
    private static boolean hidesText(String value) {
        int singles = 0;
        boolean repeat = false;
        Matcher matcher = CHARACTER_CLASS.matcher(value);
        while (matcher.find()) {
            String content = matcher.group();
            boolean[] covered = new boolean[128];
            List<Character> single = new ArrayList<>();
            for (int i = 1; i < content.length(); i++) {
                char c = content.charAt(i);
                if (c == '\\') {
                    i++;
                    continue;
                }
                if (!Character.isLetterOrDigit(c)) {
                    continue;
                }
                int end = i;
                if (i + 2 < content.length() && content.charAt(i + 1) == '-' && isRange(c, content.charAt(i + 2))) {
                    end = i + 2;
                } else {
                    while (end + 1 < content.length() && content.charAt(end + 1) == content.charAt(end) + 1
                            && isRange(content.charAt(end), content.charAt(end + 1))) {
                        end++;
                    }
                    if (end - i < 2) {
                        end = i;
                    }
                }
                if (end == i) {
                    single.add(c);
                    continue;
                }
                for (char inRange = c; inRange <= content.charAt(end); inRange++) {
                    covered[inRange] = true;
                }
                i = end;
            }
            for (char c : single) {
                repeat |= c < 128 && covered[c];
                if (c < 128) {
                    covered[c] = true;
                }
            }
            singles += single.size();
        }
        return singles > MAX_SINGLES || repeat && singles >= MIN_SINGLES_WITH_REPEAT;
    }

    private static boolean isRange(char from, char to) {
        return from < to && (from >= '0' && to <= '9' || from >= 'A' && to <= 'Z' || from >= 'a' && to <= 'z');
    }

    static boolean looksSecret(String value) {
        return value.length() >= MIN_LENGTH && Checksums.shannonEntropy(value) >= MIN_ENTROPY;
    }
}
