package com.agentshield.inspection;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Builds the redacted preview of a held request's arguments (V17).
 *
 * It always runs EVERY detector, including ones switched off for decisions with agentshield.inspection.*: those
 * switches change what is held or denied, never what may be stored. Redaction happens before anything is cut, so a cut
 * can never leave half of a value undetected.
 *
 * {@link #build} never throws: a preview that cannot be built is UNAVAILABLE and the review is still created.
 */
@Component
public class ArgumentPreviewBuilder {

    private static final Logger log = LoggerFactory.getLogger(ArgumentPreviewBuilder.class);

    /** Characters kept of one value. */
    public static final int MAX_VALUE_LENGTH = 10_000;
    /** Characters kept in one preview, paths included. */
    public static final int MAX_TOTAL_LENGTH = 20_000;
    public static final int MAX_ENTRIES = 100;
    static final int MAX_PATH_LENGTH = 200;

    private final boolean enabled;
    private final List<Detector> detectors;

    @Autowired
    public ArgumentPreviewBuilder(@Value("${agentshield.review.content-preview.enabled:true}") boolean enabled) {
        this(enabled, ContentInspector.allDetectors());
    }

    public ArgumentPreviewBuilder(boolean enabled, List<Detector> detectors) {
        this.enabled = enabled;
        this.detectors = List.copyOf(detectors);
    }

    /** @param arguments the request's arguments, or null when it had none */
    public ArgumentPreview build(PreparedArguments arguments) {
        if (!enabled) {
            return ArgumentPreview.empty(ArgumentPreview.Status.DISABLED);
        }
        if (arguments == null) {
            return ArgumentPreview.empty(ArgumentPreview.Status.NO_ARGUMENTS);
        }
        try {
            Entries entries = new Entries();
            walk(arguments.node(), "", null, entries);
            return entries.toPreview();
        } catch (RuntimeException | StackOverflowError e) {
            // Only the type: a message could quote the content.
            log.warn("The content preview of a review could not be built ({}).", e.getClass().getSimpleName());
            return ArgumentPreview.empty(ArgumentPreview.Status.UNAVAILABLE);
        }
    }

    private void walk(JsonNode node, String path, String key, Entries entries) {
        if (node.isArray() && !node.isEmpty()) {
            for (int i = 0; i < node.size(); i++) {
                String flag = ContentInspector.precedingFlag(node, i);
                walk(node.get(i), path + "[" + i + "]", flag != null ? flag : key, entries);
            }
        } else if (node.isObject() && !node.isEmpty()) {
            var fields = node.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> field = fields.next();
                walk(field.getValue(), path + segment(path, redact(field.getKey(), null)), field.getKey(), entries);
            }
        } else if (node.isContainerNode()) {
            entries.add(path, node.isArray() ? "[]" : "{}");
        } else {
            entries.add(path, redact(node.asText(), key));
        }
    }

    private static String segment(String path, String name) {
        if (!ContentInspector.isSimpleKey(name)) {
            return "[\"" + name + "\"]";
        }
        return path.isEmpty() ? name : "." + name;
    }

    /**
     * The text with each finding replaced by [REDACTED:TYPE]. A text that holds a secret is replaced completely: a
     * detector may match only part of it (the header of a private key, the start of a very long password). So is any
     * value of a field or flag named like a password or token, even one too simple for the detector to call a secret.
     */
    private String redact(String text, String key) {
        if (key != null && !text.isBlank() && GenericSecretDetector.isSecretName(key)) {
            return "[REDACTED:" + GenericSecretDetector.TYPE + "]";
        }
        List<Detection> spans = new ArrayList<>();
        for (Detector detector : detectors) {
            List<Detection> found = detector.detect(text, key);
            if (!found.isEmpty() && detector.category() == FindingCategory.SECRET) {
                return "[REDACTED:" + found.get(0).type() + "]";
            }
            spans.addAll(found);
        }
        return storable(ContentInspector.redact(text, spans));
    }

    /** PostgreSQL's jsonb rejects NUL and unpaired surrogates, so they become visible stand-ins. */
    private static String storable(String text) {
        StringBuilder out = null;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            boolean pair = Character.isHighSurrogate(c) && i + 1 < text.length()
                    && Character.isLowSurrogate(text.charAt(i + 1));
            if (pair) {
                i++;
            } else if (c == 0 || Character.isSurrogate(c)) {
                if (out == null) {
                    out = new StringBuilder(text);
                }
                out.setCharAt(i, c == 0 ? '\u2400' : '\uFFFD');
            }
        }
        return out == null ? text : out.toString();
    }

    /** Collects entries within the limits and counts everything that did not fit. */
    private static final class Entries {
        private final List<ArgumentPreview.Entry> kept = new ArrayList<>();
        private int used;
        private int hiddenCharacters;
        private int hiddenEntries;

        void add(String fullPath, String fullText) {
            String path = cut(fullPath, MAX_PATH_LENGTH);
            int room = MAX_TOTAL_LENGTH - used - path.length();
            if (kept.size() >= MAX_ENTRIES || room <= 0) {
                hiddenEntries++;
                hiddenCharacters += fullText.length();
                return;
            }
            String text = cut(fullText, Math.min(MAX_VALUE_LENGTH, room));
            int hidden = fullPath.length() - path.length() + fullText.length() - text.length();
            kept.add(new ArgumentPreview.Entry(path, text, hidden));
            used += path.length() + text.length();
            hiddenCharacters += hidden;
        }

        ArgumentPreview toPreview() {
            return new ArgumentPreview(ArgumentPreview.Status.AVAILABLE, List.copyOf(kept),
                    hiddenCharacters > 0 || hiddenEntries > 0, hiddenCharacters, hiddenEntries);
        }

        private static String cut(String text, int max) {
            if (text.length() <= max) {
                return text;
            }
            return text.substring(0, Character.isHighSurrogate(text.charAt(max - 1)) ? max - 1 : max);
        }
    }
}
