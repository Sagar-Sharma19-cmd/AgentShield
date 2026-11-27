package com.agentshield.exception;

/**
 * A single invalid body field (400), reported in the same shape as bean validation errors:
 * {@code message = "Request validation failed"}, {@code fieldErrors = {field: message}}.
 */
public class FieldValidationException extends RuntimeException {

    private final String field;

    public FieldValidationException(String field, String message) {
        super(message);
        this.field = field;
    }

    public String getField() {
        return field;
    }
}
