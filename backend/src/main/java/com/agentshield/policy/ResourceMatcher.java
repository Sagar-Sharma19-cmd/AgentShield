package com.agentshield.policy;

import java.util.List;

/**
 * The {@code match.resource} block of a rule. The rule's resource condition holds when ANY listed pattern matches
 * (across all four kinds). Patterns are stored lower-cased and compared with the lower-cased resource, the same
 * case handling as the original Java rules. Plain substring/prefix/suffix tests and a linear-time glob: no regex.
 */
record ResourceMatcher(List<String> contains, List<String> startsWith, List<String> endsWith,
                       List<GlobPattern> globs) {

    ResourceMatcher {
        contains = List.copyOf(contains);
        startsWith = List.copyOf(startsWith);
        endsWith = List.copyOf(endsWith);
        globs = List.copyOf(globs);
    }

    boolean matches(String lowerCaseResource) {
        for (String pattern : endsWith) {
            if (lowerCaseResource.endsWith(pattern)) {
                return true;
            }
        }
        for (String pattern : contains) {
            if (lowerCaseResource.contains(pattern)) {
                return true;
            }
        }
        for (String pattern : startsWith) {
            if (lowerCaseResource.startsWith(pattern)) {
                return true;
            }
        }
        for (GlobPattern glob : globs) {
            if (glob.matches(lowerCaseResource)) {
                return true;
            }
        }
        return false;
    }
}
