package com.agentshield.policy;

import java.util.Locale;

/**
 * A resource glob from a policy rule. {@code *} matches any run of characters except {@code /}, {@code **} matches
 * any run including {@code /}, {@code ?} matches one character except {@code /}. Every other character is literal.
 * The whole resource must match.
 *
 * Matching is a dynamic programme over (pattern token, resource position), O(pattern x resource) with no
 * backtracking, so a hostile pattern cannot cause catastrophic run time (no regex, no ReDoS). Patterns are
 * lower-cased like the resource they are compared with.
 */
final class GlobPattern {

    private static final char LITERAL = 'L';
    private static final char ONE = '?';
    private static final char STAR = '*';
    private static final char GLOBSTAR = 'G';

    private final String source;
    private final char[] kinds;
    private final char[] literals;

    GlobPattern(String pattern) {
        this.source = pattern.toLowerCase(Locale.ROOT);
        char[] kindBuffer = new char[source.length()];
        char[] literalBuffer = new char[source.length()];
        int count = 0;
        for (int i = 0; i < source.length(); i++) {
            char c = source.charAt(i);
            if (c == '*') {
                boolean doubled = i + 1 < source.length() && source.charAt(i + 1) == '*';
                char kind = doubled ? GLOBSTAR : STAR;
                if (doubled) {
                    i++;
                    while (i + 1 < source.length() && source.charAt(i + 1) == '*') {
                        i++; // *** behaves as **
                    }
                }
                // Adjacent stars collapse: * then ** is **.
                if (count > 0 && (kindBuffer[count - 1] == STAR || kindBuffer[count - 1] == GLOBSTAR)) {
                    if (kind == GLOBSTAR) {
                        kindBuffer[count - 1] = GLOBSTAR;
                    }
                    continue;
                }
                kindBuffer[count++] = kind;
            } else if (c == '?') {
                kindBuffer[count++] = ONE;
            } else {
                kindBuffer[count] = LITERAL;
                literalBuffer[count++] = c;
            }
        }
        this.kinds = java.util.Arrays.copyOf(kindBuffer, count);
        this.literals = java.util.Arrays.copyOf(literalBuffer, count);
    }

    /** True when the whole (already lower-cased) resource matches. */
    boolean matches(String resource) {
        int n = resource.length();
        boolean[] current = new boolean[n + 1];
        boolean[] next = new boolean[n + 1];
        current[0] = true;
        for (int t = 0; t < kinds.length; t++) {
            java.util.Arrays.fill(next, false);
            switch (kinds[t]) {
                case LITERAL -> {
                    for (int i = 0; i < n; i++) {
                        next[i + 1] = current[i] && resource.charAt(i) == literals[t];
                    }
                }
                case ONE -> {
                    for (int i = 0; i < n; i++) {
                        next[i + 1] = current[i] && resource.charAt(i) != '/';
                    }
                }
                case STAR -> {
                    next[0] = current[0];
                    for (int i = 1; i <= n; i++) {
                        next[i] = current[i] || (next[i - 1] && resource.charAt(i - 1) != '/');
                    }
                }
                default -> { // GLOBSTAR
                    next[0] = current[0];
                    for (int i = 1; i <= n; i++) {
                        next[i] = current[i] || next[i - 1];
                    }
                }
            }
            boolean[] swap = current;
            current = next;
            next = swap;
        }
        return current[n];
    }

    String source() {
        return source;
    }

    @Override
    public String toString() {
        return source;
    }
}
