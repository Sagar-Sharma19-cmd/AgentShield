package com.agentshield.inspection;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;

/**
 * Content inspection (Phase V13): looks at what an agent is about to send to a tool, not only which tool,
 * action and resource. Walks every string (and number, and object key) of the arguments plus the resource, runs
 * each enabled detector, and returns redacted findings with the strictest verdict: any SECRET is DENY, any PII or
 * PROMPT_INJECTION is REVIEW, otherwise CLEAN. A string can itself be JSON text or source code, so each one is scanned
 * as it is and with its escape sequences decoded ({@link JsonEscapes}).
 *
 * Configuration: {@code agentshield.inspection.enabled} (default true) and
 * {@code agentshield.inspection.<detector>.enabled} (default true) for each detector name in {@link #allDetectors()}.
 *
 * Raw values never leave this class: a {@link Finding} holds a JSON path and a redacted preview only. Nothing here
 * logs anything.
 */
@Component
public class ContentInspector {

    /** Findings kept per request; the rest are only counted (keeps audit rows and reasons small). */
    public static final int MAX_FINDINGS = 50;
    /** A JSON path segment longer than this is shortened in locations. */
    static final int MAX_LOCATION_LENGTH = 200;

    private static final Pattern SIMPLE_KEY = Pattern.compile("[A-Za-z_$][A-Za-z0-9_$-]{0,63}");
    private static final Pattern FLAG = Pattern.compile("-{1,2}[A-Za-z0-9][A-Za-z0-9_-]{0,62}");

    private final boolean enabled;
    private final List<Detector> detectors;

    @Autowired
    public ContentInspector(Environment environment) {
        this(environment.getProperty("agentshield.inspection.enabled", Boolean.class, true),
                allDetectors().stream()
                        .filter(d -> environment.getProperty("agentshield.inspection." + d.name() + ".enabled",
                                Boolean.class, true))
                        .toList());
    }

    public ContentInspector(boolean enabled, List<Detector> detectors) {
        this.enabled = enabled;
        this.detectors = List.copyOf(detectors);
    }

    /** Every detector, in the order findings are reported. */
    public static List<Detector> allDetectors() {
        return List.of(
                new AwsAccessKeyDetector(), new AwsSecretKeyDetector(), new PrivateKeyDetector(),
                new GitHubTokenDetector(), new SlackTokenDetector(), new StripeKeyDetector(),
                new GoogleApiKeyDetector(), new JwtDetector(), new GenericSecretDetector(),
                new EmailDetector(), new CreditCardDetector(), new PanDetector(), new AadhaarDetector(),
                new PhoneDetector(), new PromptInjectionDetector(), new HiddenUnicodeDetector());
    }

    public boolean enabled() {
        return enabled;
    }

    public List<String> enabledDetectorNames() {
        return detectors.stream().map(Detector::name).toList();
    }

    /**
     * Inspects a request's resource and, when present, its arguments (V13.1: the resource is inspected on every
     * request, with or without arguments). Only with inspection disabled is nothing inspected, and the result is
     * then {@link InspectionResult#NOT_INSPECTED}. A clean request is CLEAN with no findings.
     */
    public InspectionResult inspect(PreparedArguments arguments, String resource) {
        if (!enabled) {
            return InspectionResult.NOT_INSPECTED;
        }
        Collector collector = new Collector();
        if (arguments != null) {
            walk(arguments.node(), "arguments", null, collector);
        }
        if (resource != null) {
            collector.scan(resource, null, "resource");
        }
        return new InspectionResult(collector.verdict, collector.findings, collector.total);
    }

    /**
     * Inspects free text (tool output). Returns the verdict, the findings at {@code location}, and the content with
     * every finding span replaced by {@code [REDACTED:<TYPE>]}. An instruction-override phrase is redacted to the end of
     * its sentence or line ({@link InjectionSpans}); the verdict and the findings describe what was detected, before
     * that widening. Escape sequences are seen through ({@link JsonEscapes}), and valid JSON stays valid. With inspection
     * disabled the content is returned unchanged with a CLEAN verdict.
     */
    public TextInspection inspectText(String content, String location) {
        if (!enabled || content == null || content.isEmpty()) {
            return new TextInspection(InspectionVerdict.CLEAN, List.of(), 0, content, false);
        }
        Collector collector = new Collector();
        List<JsonEscapes> views = JsonEscapes.views(content);
        List<Detection> spans = collector.scan(content, null, location, views);
        return new TextInspection(collector.verdict, collector.findings, collector.total,
                redact(content, keepEscapesWhole(content, InjectionSpans.widen(content, spans), views)), collector.promptInjection);
    }

    /**
     * In JSON text a match can begin or end inside an escape sequence: in {@code "\nbob@example.com"} the address
     * is matched from the n. Redacting from there would leave a lone backslash and invalid JSON, so a span is moved to
     * whole escape sequences, and the backslashes directly before it are redacted with it.
     */
    private static List<Detection> keepEscapesWhole(String content, List<Detection> spans, List<JsonEscapes> views) {
        return spans.stream().map(original -> {
            Detection span = original;
            for (JsonEscapes view : views) {
                span = view.align(span);
            }
            int start = span.start();
            while (start > 0 && content.charAt(start - 1) == '\\') {
                start--;
            }
            return start == span.start() ? span : new Detection(span.type(), start, span.end());
        }).toList();
    }

    /** The text with only its SECRET spans replaced by [REDACTED:TYPE] (used to audit a resource that held a secret). */
    public String redactSecrets(String text) {
        if (text == null || text.isEmpty()) {
            return text;
        }
        List<JsonEscapes> views = JsonEscapes.views(text);
        List<Detection> spans = new ArrayList<>();
        for (Detector detector : detectors) {
            if (detector.category() == FindingCategory.SECRET) {
                spans.addAll(detector.detect(text, null));
                for (JsonEscapes view : views) {
                    view.detect(detector, null).forEach(match -> spans.add(view.inOriginal(match)));
                }
            }
        }
        return redact(text, spans.isEmpty() ? spans : keepEscapesWhole(text, spans, views));
    }

    private void walk(JsonNode node, String path, String key, Collector collector) {
        if (node == null || node.isNull()) {
            return;
        }
        if (node.isTextual()) {
            collector.scan(node.textValue(), key, path);
        } else if (node.isNumber()) {
            collector.scan(node.asText(), key, path);
        } else if (node.isArray()) {
            for (int i = 0; i < node.size(); i++) {
                walk(node.get(i), path + "[" + i + "]", precedingFlag(node, i), collector);
            }
        } else if (node.isObject()) {
            int index = 0;
            var fields = node.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> field = fields.next();
                index++;
                String name = field.getKey();
                // A field name can itself be sensitive: inspect it, and never put a sensitive name into a path.
                boolean nameHasFindings = !collector.scan(name, null, path + " (field name #" + index + ")").isEmpty();
                String segment = !nameHasFindings && isSimpleKey(name)
                        ? "." + name
                        : ".<field #" + index + ">";
                walk(field.getValue(), shorten(path + segment), name, collector);
            }
        }
    }

    /** In an argv-style list, "--password" makes the next element the password's value. Null when there is no flag. */
    static String precedingFlag(JsonNode array, int index) {
        if (index == 0 || !array.get(index - 1).isTextual()) {
            return null;
        }
        String previous = array.get(index - 1).textValue();
        return FLAG.matcher(previous).matches() ? previous : null;
    }

    static boolean isSimpleKey(String name) {
        return SIMPLE_KEY.matcher(name).matches();
    }

    private static String shorten(String location) {
        return location.length() <= MAX_LOCATION_LENGTH ? location
                : "…" + location.substring(location.length() - (MAX_LOCATION_LENGTH - 1));
    }

    /** Replaces each span with [REDACTED:TYPE]; overlapping spans are merged into the first one's type. */
    static String redact(String content, List<Detection> spans) {
        if (spans.isEmpty()) {
            return content;
        }
        List<Detection> sorted = new ArrayList<>(spans);
        sorted.sort(Comparator.comparingInt(Detection::start).thenComparing(d -> -d.end()));
        StringBuilder out = new StringBuilder(content.length());
        int cursor = 0;
        Detection open = null;
        int openEnd = -1;
        for (Detection d : sorted) {
            if (open != null && d.start() < openEnd) {
                openEnd = Math.max(openEnd, d.end());
                continue;
            }
            if (open != null) {
                out.append("[REDACTED:").append(open.type()).append(']');
                cursor = openEnd;
            }
            out.append(content, cursor, d.start());
            open = d;
            openEnd = d.end();
        }
        out.append("[REDACTED:").append(open.type()).append(']');
        out.append(content, openEnd, content.length());
        return out.toString();
    }

    /** The redacted preview of a matched value. */
    static String preview(FindingCategory category, String type, String value) {
        int length = value.codePointCount(0, value.length());
        if (category == FindingCategory.PII) {
            return "[" + type + "] (" + length + " chars)";
        }
        if (type.equals("UNICODE_TAG_CHARACTERS") || type.equals("BIDI_CONTROL")) {
            return length + " hidden character" + (length == 1 ? "" : "s");
        }
        int headEnd = value.offsetByCodePoints(0, Math.min(4, length));
        return storable(value.substring(0, headEnd)) + "… (" + length + " chars)";
    }

    /** PostgreSQL's jsonb rejects NUL and unpaired surrogates, so they become visible stand-ins. */
    static String storable(String text) {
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

    /** One finding before it is redacted: its span in the scanned text and the value the detector saw. */
    private record Match(Detection span, FindingCategory category, String value) {
    }

    /**
     * The matches to report. One value can be found twice, from its middle in the original text and completely in a
     * decoded view, so of overlapping matches of one type only the first is reported. All of them are redacted.
     */
    private static List<Match> withoutRepeats(List<Match> matches) {
        List<Match> sorted = new ArrayList<>(matches);
        sorted.sort(Comparator.comparingInt((Match m) -> m.span().start()).thenComparing(m -> -m.span().end()));
        Map<String, Integer> reached = new HashMap<>();
        Set<Match> repeats = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Match match : sorted) {
            String type = match.span().type();
            if (match.span().start() < reached.getOrDefault(type, -1)) {
                repeats.add(match);
            }
            reached.merge(type, match.span().end(), Math::max);
        }
        return matches.stream().filter(match -> !repeats.contains(match)).toList();
    }

    /** Accumulates findings and the strictest verdict for one inspection. */
    private final class Collector {
        private final List<Finding> findings = new ArrayList<>();
        private InspectionVerdict verdict = InspectionVerdict.CLEAN;
        private int total;
        private boolean promptInjection;

        /** Runs every detector over one string, as it is and with its JSON escapes decoded, and records its findings at {@code location}. */
        List<Detection> scan(String text, String key, String location) {
            return text == null ? List.of() : scan(text, key, location, JsonEscapes.views(text));
        }

        /** The same with the string's decoded {@code views} given. The spans are always spans of {@code text}. */
        List<Detection> scan(String text, String key, String location, List<JsonEscapes> views) {
            if (text == null || text.isEmpty()) {
                return List.of();
            }
            List<Match> matches = new ArrayList<>();
            // Start to end of the kept spans that no other one contains, so the lookup stays fast with many findings.
            TreeMap<Integer, Integer> covered = new TreeMap<>();
            // Detector by detector, secrets first: a secret found only in a decoded view must not be skipped because an
            // address found in the original text surrounds it.
            for (Detector detector : detectors) {
                for (Detection found : detector.detect(text, key)) {
                    keep(found, detector.category(), text.substring(found.start(), found.end()), covered, matches);
                }
                for (JsonEscapes view : views) {
                    for (Detection found : view.detect(detector, key)) {
                        keep(view.inOriginal(found), detector.category(),
                                view.text().substring(found.start(), found.end()), covered, matches);
                    }
                }
            }
            for (Match match : views.isEmpty() ? matches : withoutRepeats(matches)) {
                total++;
                promptInjection |= match.category() == FindingCategory.PROMPT_INJECTION;
                verdict = verdict.max(match.category().verdict());
                if (findings.size() < MAX_FINDINGS) {
                    String type = match.span().type();
                    findings.add(new Finding(match.category(), type, shorten(location),
                            preview(match.category(), type, match.value())));
                }
            }
            return matches.stream().map(Match::span).toList();
        }

        /** Keeps a match unless one kept before contains it. */
        private static void keep(Detection span, FindingCategory category, String value,
                                 TreeMap<Integer, Integer> covered, List<Match> matches) {
            Map.Entry<Integer, Integer> before = covered.floorEntry(span.start());
            if (before != null && before.getValue() >= span.end()) {
                return;
            }
            Map.Entry<Integer, Integer> inside = covered.ceilingEntry(span.start());
            while (inside != null && inside.getValue() <= span.end()) {
                covered.remove(inside.getKey());
                inside = covered.higherEntry(span.start());
            }
            covered.put(span.start(), span.end());
            matches.add(new Match(span, category, value));
        }
    }
}
