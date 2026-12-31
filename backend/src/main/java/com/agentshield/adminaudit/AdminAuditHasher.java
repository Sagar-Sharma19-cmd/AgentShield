package com.agentshield.adminaudit;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;

/**
 * The hash of one admin audit row: SHA-256 (lower-case hex) of the UTF-8 encoding of
 *
 * <pre>
 *   prev_hash "\n" at "\n" field(actor) field(action) field(target) field(detail)
 * </pre>
 *
 * where {@code at} is ISO-8601 UTC truncated to microseconds (the precision PostgreSQL stores), and
 * {@code field(v)} is {@code "<length>:" v "\n"}, or {@code "-\n"} for null. The length prefix makes the encoding
 * unambiguous, so no two different rows can produce the same input by moving text between fields.
 */
public final class AdminAuditHasher {

    /** prev_hash of the first row in the chain. */
    public static final String GENESIS = "0".repeat(64);

    private AdminAuditHasher() {
    }

    /** The timestamp exactly as it is stored and hashed. */
    public static Instant normalize(Instant at) {
        return at.truncatedTo(ChronoUnit.MICROS);
    }

    public static String hash(String prevHash, Instant at, String actor, String action, String target, String detail) {
        StringBuilder input = new StringBuilder(256)
                .append(prevHash).append('\n')
                .append(normalize(at)).append('\n');
        field(input, actor);
        field(input, action);
        field(input, target);
        field(input, detail);
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(input.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
    }

    public static String hash(AdminAuditEntry e) {
        return hash(e.getPrevHash(), e.getAt(), e.getActor(), e.getAction(), e.getTarget(), e.getDetail());
    }

    private static void field(StringBuilder input, String value) {
        if (value == null) {
            input.append("-\n");
        } else {
            input.append(value.length()).append(':').append(value).append('\n');
        }
    }
}
