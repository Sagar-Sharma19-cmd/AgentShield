package com.agentshield.auth;

import com.agentshield.config.MutableClock;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LoginThrottleTest {

    private final MutableClock clock = new MutableClock(Instant.parse("2026-11-27T10:00:00Z"));
    private final LoginThrottle throttle = new LoginThrottle(clock);

    private void fail(String email, int times) {
        for (int i = 0; i < times; i++) {
            assertEquals(0, throttle.tryAcquire(email));
            throttle.recordFailure(email);
        }
    }

    @Test
    @DisplayName("Four failures never throttle; the fifth starts the 30 s delay")
    void fiveFailuresStartDelay() {
        fail("a@x.test", 4);
        assertEquals(0, throttle.tryAcquire("a@x.test"));
        throttle.recordFailure("a@x.test");
        long wait = throttle.tryAcquire("a@x.test");
        assertTrue(wait >= 30 && wait <= 31, "wait was " + wait);
    }

    @Test
    @DisplayName("A throttled attempt does not extend the delay; the next one after 30 s is allowed")
    void delayElapses() {
        fail("b@x.test", 5);
        clock.advance(Duration.ofSeconds(10));
        assertTrue(throttle.tryAcquire("b@x.test") > 0);
        clock.advance(Duration.ofSeconds(20));
        assertEquals(0, throttle.tryAcquire("b@x.test"));
        // That attempt was reserved: a parallel one right after it waits again.
        assertTrue(throttle.tryAcquire("b@x.test") > 0);
    }

    @Test
    @DisplayName("Success clears the record; other emails are independent; old failures fall out of the 15 min window")
    void independentAndWindowed() {
        fail("c@x.test", 5);
        assertEquals(0, throttle.tryAcquire("d@x.test"));
        throttle.recordSuccess("c@x.test");
        assertEquals(0, throttle.tryAcquire("c@x.test"));

        fail("e@x.test", 5);
        clock.advance(Duration.ofMinutes(15).plusSeconds(1));
        assertEquals(0, throttle.tryAcquire("e@x.test"));
        throttle.recordFailure("e@x.test");
        assertEquals(0, throttle.tryAcquire("e@x.test"));
    }
}
