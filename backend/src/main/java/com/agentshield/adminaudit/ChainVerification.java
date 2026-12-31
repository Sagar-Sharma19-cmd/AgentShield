package com.agentshield.adminaudit;

/**
 * Result of recomputing the admin audit chain. When {@code intact} is false, {@code firstBrokenId} is the first
 * row whose hash does not recompute or whose prev_hash does not match the previous row's hash, and
 * {@code reason} says which.
 */
public record ChainVerification(boolean intact, long checkedRows, Long firstBrokenId, String reason) {

    static ChainVerification ok(long checked) {
        return new ChainVerification(true, checked, null, null);
    }

    static ChainVerification broken(long checked, long id, String reason) {
        return new ChainVerification(false, checked, id, reason);
    }
}
