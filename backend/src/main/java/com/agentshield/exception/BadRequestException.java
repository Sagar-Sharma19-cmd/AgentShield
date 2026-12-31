package com.agentshield.exception;

/** A request the caller must change (400). The message is shown to the caller, so it never contains secrets. */
public class BadRequestException extends RuntimeException {
    public BadRequestException(String message) {
        super(message);
    }
}
