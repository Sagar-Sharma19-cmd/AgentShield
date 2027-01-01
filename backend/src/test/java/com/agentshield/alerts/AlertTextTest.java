package com.agentshield.alerts;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

class AlertTextTest {

    @Test
    @DisplayName("Secrets and personal data are redacted before the text is shortened")
    void redacted() {
        String key = "AKIA" + "IOSFODNN7EXAMPLE";
        assertEquals("/files/[REDACTED:AWS_ACCESS_KEY]/x", AlertText.clean("/files/" + key + "/x", 200));
        assertFalse(AlertText.clean("mail alice" + "@example.com", 200).contains("alice"));
        // The cut falls inside the key: no part of it may be left.
        assertFalse(AlertText.clean("x".repeat(20) + " " + key, 30).contains("AKIA"));
    }

    @Test
    @DisplayName("Line breaks and invisible characters are marked; spaces collapse; empty text becomes a dash")
    void oneLine() {
        assertEquals("a[U+000D][U+000A]b[U+2028]c[U+202E]d[U+0000] e", AlertText.oneLine("a\r\nb\u2028c\u202Ed\u0000\t e ", 200));
        assertEquals("[U+200B][U+3164][U+FE0F][U+E0041]", AlertText.oneLine("\u200B\u3164\uFE0F\uDB40\uDC41", 200));
        assertEquals("-", AlertText.clean(null, 10));
        assertEquals("-", AlertText.clean(" \t", 10));
        assertEquals("abc…", AlertText.oneLine("abcdef", 3));
        assertEquals("😀😀…", AlertText.oneLine("😀😀😀", 2));
        assertEquals("abc", AlertText.oneLine("abc", 3));
        // A mark is never cut in half.
        assertEquals("ab…", AlertText.oneLine("ab\u200Bc", 5));
    }

    @Test
    @DisplayName("A secret split by invisible characters is still redacted")
    void splitSecret() {
        String cleaned = AlertText.clean("key AKIA" + "IOSF\u200BODNN7EXAMPLE", 200);
        assertEquals("[invisible characters removed] key [REDACTED:AWS_ACCESS_KEY]", cleaned);
    }
}
