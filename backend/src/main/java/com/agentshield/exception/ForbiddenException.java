package com.agentshield.exception;

/** The caller is authenticated and has the role, but a rule forbids this action for them (403). */
public class ForbiddenException extends RuntimeException {

    public ForbiddenException(String message) {
        super(message);
    }
}
