package com.agentshield.alerts;

import java.time.Duration;

/**
 * How a channel is protected from floods.
 *
 * @param groupOthers   true: everything except held reviews is collected into one message per {@code groupInterval}
 * @param groupInterval how long a group collects before it is sent. Alerts over the limit below are grouped too, so
 *                      they arrive late and together instead of being lost
 * @param maxImmediate  most messages sent at once per {@code window}. Other alerts may use only half of them, so a
 *                      flood of denials cannot crowd out a held review
 */
public record DeliveryRules(boolean groupOthers, Duration groupInterval, int maxImmediate, Duration window) {

    public DeliveryRules {
        if (groupInterval.isNegative() || groupInterval.isZero() || window.isNegative() || window.isZero()
                || maxImmediate < 1) {
            throw new IllegalArgumentException("Alert intervals and limits must be positive.");
        }
    }
}
