package com.agentshield.exception;

/** 401 with a fixed, non-revealing message (for example "Invalid email or password"). */
public class UnauthorizedException extends RuntimeException {
    public UnauthorizedException(String message) {
        super(message);
    }
}
