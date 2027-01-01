package com.agentshield.inspection;

import com.agentshield.inspection.ArgumentPreview.Entry;
import com.agentshield.inspection.ArgumentPreview.Status;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ArgumentPreviewBuilderTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final ArgumentPreviewBuilder builder = new ArgumentPreviewBuilder(true);

    private static PreparedArguments prepared(Object value) {
        return new ArgumentLimits(65_536, 10).prepare(MAPPER.valueToTree(value));
    }

    private ArgumentPreview build(Object value) {
        return builder.build(prepared(value));
    }

    private static Map<String, Object> ordered(Object... pairs) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            map.put((String) pairs[i], pairs[i + 1]);
        }
        return map;
    }

    @Test
    @DisplayName("One entry per value, in the order sent, with every type shown")
    void entries() {
        ArgumentPreview preview = build(ordered("title", "Demo issue", "labels", List.of("bug", 7), "draft", false,
                "meta", ordered("a b", "x"), "none", null, "empty", List.of(), "blank", ""));
        assertEquals(Status.AVAILABLE, preview.status());
        assertEquals(List.of(new Entry("title", "Demo issue", 0), new Entry("labels[0]", "bug", 0), new Entry("labels[1]", "7", 0),
                new Entry("draft", "false", 0), new Entry("meta[\"a b\"]", "x", 0), new Entry("none", "null", 0),
                new Entry("empty", "[]", 0), new Entry("blank", "", 0)), preview.entries());
        assertFalse(preview.truncated());
        assertEquals(List.of(new Entry("", "git status", 0)), build("git status").entries());
    }

    @Test
    @DisplayName("No arguments, and the switch turned off")
    void statuses() {
        assertEquals(Status.NO_ARGUMENTS, builder.build(null).status());
        assertEquals(Status.DISABLED, new ArgumentPreviewBuilder(false).build(prepared("x")).status());
    }

    @Test
    @DisplayName("Every secret and PII type is redacted in values, keys, nested values, numbers and flags")
    void redacted() throws Exception {
        List<String> raw = List.of(TestSecrets.AWS_ACCESS_KEY, TestSecrets.PEM_HEADER, TestSecrets.GITHUB_PAT,
                TestSecrets.SLACK_TOKEN, TestSecrets.STRIPE_LIVE, TestSecrets.GOOGLE_API_KEY, TestSecrets.JWT, TestSecrets.EMAIL,
                TestSecrets.CARD, TestSecrets.PAN, TestSecrets.AADHAAR, TestSecrets.PHONE);
        for (String value : raw) {
            ArgumentPreview preview = build(ordered("text", "before " + value + " after", value, "as a key",
                    "deep", List.of(ordered("x", List.of(value)))));
            String json = MAPPER.writeValueAsString(preview);
            assertFalse(json.contains(value), "raw value of length " + value.length());
            assertEquals(3, preview.entries().size());
            assertTrue(preview.entries().stream().allMatch(e -> (e.path() + e.text()).contains("[REDACTED:")));
        }
        String json = MAPPER.writeValueAsString(build(ordered("card", 4111111111111111L,
                "aws_secret_access_key", TestSecrets.AWS_SECRET_KEY, "password", "hunter22",
                "token", List.of("abc", "def"), "argv", List.of("--password", TestSecrets.HIGH_ENTROPY_PASSWORD))));
        for (String value : List.of("4111111111111111", TestSecrets.AWS_SECRET_KEY, "hunter22", "abc", "def",
                TestSecrets.HIGH_ENTROPY_PASSWORD)) {
            assertFalse(json.contains(value));
        }
    }

    @Test
    @DisplayName("A value with a secret is replaced completely, so the body of a private key is never kept")
    void wholeSecretValue() {
        ArgumentPreview preview = build(ordered("key", TestSecrets.PEM_HEADER + "\nMIIBOgIBAAJBAKj34GkxFhD9\n-----END"));
        assertEquals("[REDACTED:PRIVATE_KEY]", preview.entries().get(0).text());
    }

    @Test
    @DisplayName("An argument that is JSON text itself: values behind escape sequences are not stored")
    void jsonTextArgument() throws Exception {
        for (String value : List.of(TestSecrets.GITHUB_PAT, TestSecrets.PAN, TestSecrets.PHONE)) {
            String text = MAPPER.writeValueAsString(ordered("note", "first\n" + value));
            String stored = build(ordered("content", text)).entries().get(0).text();
            assertFalse(stored.contains(value));
            assertTrue(stored.contains("[REDACTED:"));
        }
    }

    @Test
    @DisplayName("Long text is cut, and how much is hidden is recorded")
    void truncatedValue() {
        int extra = 1_234;
        ArgumentPreview preview = build(ordered("body", "a".repeat(ArgumentPreviewBuilder.MAX_VALUE_LENGTH + extra), "z", "last"));
        assertTrue(preview.truncated());
        assertEquals(extra, preview.hiddenCharacters());
        assertEquals(0, preview.hiddenEntries());
        assertEquals(extra, preview.entries().get(0).hiddenCharacters());
        assertEquals("last", preview.entries().get(1).text());
    }

    @Test
    @DisplayName("Redaction comes before the cut: an address across the limit leaves no fragment")
    void redactedBeforeCut() {
        String text = "a".repeat(ArgumentPreviewBuilder.MAX_VALUE_LENGTH - 7) + " " + TestSecrets.EMAIL;
        assertFalse(build(ordered("body", text)).entries().get(0).text().contains("alice"));
    }

    @Test
    @DisplayName("Values beyond the total size or the entry limit are counted, not silently dropped")
    void hiddenEntries() {
        ArgumentPreview big = build(ordered("a", "x".repeat(10_000), "b", "y".repeat(10_000), "c", "evil"));
        assertTrue(big.truncated());
        assertEquals(20_004, big.entries().stream().mapToInt(e -> e.text().length()).sum() + big.hiddenCharacters());
        assertEquals(1, big.hiddenEntries());

        ArgumentPreview many = build(IntStream.range(0, 150).boxed().toList());
        assertEquals(ArgumentPreviewBuilder.MAX_ENTRIES, many.entries().size());
        assertEquals(50, many.hiddenEntries());
        assertTrue(many.truncated());

        ArgumentPreview longKey = build(ordered("k".repeat(500), "v"));
        assertTrue(longKey.truncated());
        assertEquals(304, longKey.hiddenCharacters(), "the name as shown, with its brackets and quotes");
        // Empty values left out still count as hidden.
        assertTrue(build(java.util.Collections.nCopies(101, "")).truncated());
    }

    @Test
    @DisplayName("NUL and unpaired surrogates, which jsonb rejects, become visible stand-ins; pairs are never split")
    void storable() {
        assertEquals("a\u2400b\uFFFDc\uD83D\uDE00", build("a\u0000b\uD83Dc\uD83D\uDE00").entries().get(0).text());
        String cut = build("x" + "\uD83D\uDE00".repeat(6_000)).entries().get(0).text();
        assertFalse(Character.isHighSurrogate(cut.charAt(cut.length() - 1)));
    }

    @Test
    @DisplayName("A failure gives UNAVAILABLE, never an exception; toString shows no content")
    void failure() {
        Detector broken = new RegexDetector("broken", FindingCategory.PII, "X", java.util.regex.Pattern.compile("x")) {
            @Override
            public List<Detection> detect(String text, String key) {
                throw new IllegalStateException(text);
            }
        };
        assertEquals(Status.UNAVAILABLE, new ArgumentPreviewBuilder(true, List.of(broken)).build(prepared("x")).status());
        assertFalse(build("topsecretish").toString().contains("topsecretish"));
        assertFalse(build("topsecretish").entries().get(0).toString().contains("topsecretish"));
    }
}
