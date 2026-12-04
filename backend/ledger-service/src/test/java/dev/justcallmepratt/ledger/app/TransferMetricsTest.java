package dev.justcallmepratt.ledger.app;

import dev.justcallmepratt.ledger.domain.TransferResult;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class TransferMetricsTest {

    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
    private final TransferMetrics metrics = new TransferMetrics(registry);

    private double count(String result) {
        return registry.get(TransferMetrics.METER).tag("result", result).counter().count();
    }

    @Test
    void countsEachResultCodeUnderItsWireName() {
        metrics.record(TransferResult.CREATED);
        metrics.record(TransferResult.CREATED);
        metrics.record(TransferResult.EXCEEDS_CREDITS);

        assertThat(count("created")).isEqualTo(2.0);
        assertThat(count("exceeds_credits")).isEqualTo(1.0);
        assertThat(registry.find(TransferMetrics.METER).tag("result", "exists").counter()).isNull();
    }
}
