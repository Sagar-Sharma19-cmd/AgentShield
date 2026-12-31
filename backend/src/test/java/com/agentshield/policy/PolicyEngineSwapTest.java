package com.agentshield.policy;

import com.agentshield.model.ActionType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * P1: activation swaps the compiled snapshot atomically. Two policies whose every field differs are swapped
 * continuously while 8 threads evaluate; every result must come wholly from ONE policy (version, rule id, score,
 * reason all agree). A mixed result would mean a request saw part of each.
 */
class PolicyEngineSwapTest {

    private static String policy(String tag, int score) {
        return """
                rules:
                  - id: %1$s-read
                    description: %1$s
                    match: {actions: [READ]}
                    decision: ALLOW
                    riskScore: %2$d
                    resourceSensitivity: INTERNAL
                    reason: policy %1$s read
                default:
                  decision: DENY
                  riskScore: %2$d
                  resourceSensitivity: SENSITIVE
                  reason: policy %1$s default
                """.formatted(tag, score);
    }

    @Test
    @DisplayName("Concurrent evaluations during constant swaps never see a mixed policy")
    void atomicSwap() throws Exception {
        CompiledPolicy a = PolicyParser.parse(policy("alpha", 11), 101);
        CompiledPolicy b = PolicyParser.parse(policy("beta", 22), 202);
        PolicyEngine engine = new PolicyEngine(a);

        AtomicBoolean running = new AtomicBoolean(true);
        ExecutorService pool = Executors.newFixedThreadPool(9);
        CountDownLatch start = new CountDownLatch(1);
        try {
            Future<Integer> swapper = pool.submit(() -> {
                start.await();
                int swaps = 0;
                while (running.get()) {
                    engine.install(swaps % 2 == 0 ? b : a);
                    swaps++;
                }
                return swaps;
            });
            List<Future<int[]>> evaluators = new ArrayList<>();
            for (int t = 0; t < 8; t++) {
                final ActionType action = t % 2 == 0 ? ActionType.READ : ActionType.DELETE;
                evaluators.add(pool.submit(() -> {
                    start.await();
                    int alpha = 0;
                    int beta = 0;
                    for (int i = 0; i < 50_000; i++) {
                        PolicyEvaluationResult r = engine.evaluate(com.agentshield.dto.EvaluationRequest.builder()
                                .agentId("a").sessionId("s").tool("t").action(action).resource("src/x").build());
                        String tag = r.getPolicyVersion() == 101 ? "alpha" : "beta";
                        int score = tag.equals("alpha") ? 11 : 22;
                        String rule = action == ActionType.READ ? tag + "-read" : "default";
                        assertEquals(rule, r.getRuleId());
                        assertEquals(score, r.getRiskScore());
                        assertTrue(r.getReason().startsWith("policy " + tag + " "), r.getReason());
                        if (tag.equals("alpha")) {
                            alpha++;
                        } else {
                            beta++;
                        }
                    }
                    return new int[] {alpha, beta};
                }));
            }
            start.countDown();
            int alphaSeen = 0;
            int betaSeen = 0;
            for (Future<int[]> evaluator : evaluators) {
                int[] counts = evaluator.get(60, TimeUnit.SECONDS);
                alphaSeen += counts[0];
                betaSeen += counts[1];
            }
            running.set(false);
            assertTrue(swapper.get(10, TimeUnit.SECONDS) > 0);
            assertEquals(400_000, alphaSeen + betaSeen);
            assertTrue(alphaSeen > 0 && betaSeen > 0, "both versions were in force during the run");
        } finally {
            running.set(false);
            pool.shutdownNow();
        }
    }
}
