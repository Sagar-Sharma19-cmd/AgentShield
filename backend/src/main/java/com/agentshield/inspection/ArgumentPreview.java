package com.agentshield.inspection;

import java.util.List;

/**
 * What an approver sees of a held request's arguments (V17): redacted and limited in size. Stored on the review and
 * returned only by the review detail endpoint.
 *
 * @param status           whether there is something to show
 * @param entries          one entry per value, in the order it was sent; empty unless AVAILABLE
 * @param truncated        true when anything was cut; the two counts say how much
 * @param hiddenCharacters characters (after redaction) that are not in {@code entries}
 * @param hiddenEntries    values that were left out completely
 */
public record ArgumentPreview(Status status, List<Entry> entries, boolean truncated, int hiddenCharacters,
                              int hiddenEntries) {

    public enum Status {
        AVAILABLE,
        /** The request carried no arguments. */
        NO_ARGUMENTS,
        /** It could not be built. The review exists all the same. */
        UNAVAILABLE,
        /** Switched off with agentshield.review.content-preview.enabled. */
        DISABLED
    }

    /**
     * @param path             where the value is, for example {@code title} or {@code labels[0]}; empty when the
     *                         arguments are a single string
     * @param text             the redacted value
     * @param hiddenCharacters characters cut from the path and the end of the text
     */
    public record Entry(String path, String text, int hiddenCharacters) {
        @Override
        public String toString() {
            return "Entry[" + text.length() + " chars]";
        }
    }

    static ArgumentPreview empty(Status status) {
        return new ArgumentPreview(status, List.of(), false, 0, 0);
    }

    /** Never shows the content, so an accidental log line cannot either. */
    @Override
    public String toString() {
        return "ArgumentPreview[" + status + ", " + entries.size() + " entries, truncated=" + truncated + "]";
    }
}
