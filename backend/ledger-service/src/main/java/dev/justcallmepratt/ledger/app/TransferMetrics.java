package dev.justcallmepratt.ledger.app;

import dev.justcallmepratt.ledger.domain.TransferResult;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Counts every transfer outcome as {@code ledger.transfers{result=<code>}} (Prometheus:
 * {@code ledger_transfers_total}). The tag is the wire result code from docs/API.md, a closed
 * set of about forty values, so cardinality stays bounded.
 */
@Component
public class TransferMetrics {

    static final String METER = "ledger.transfers";

    private final MeterRegistry registry;
    private final Map<TransferResult, Counter> counters = new ConcurrentHashMap<>();

    public TransferMetrics(MeterRegistry registry) {
        this.registry = registry;
    }

    public void record(TransferResult result) {
        counters.computeIfAbsent(result, r -> Counter.builder(METER)
                .description("Transfers submitted, by result code")
                .tag("result", r.code())
                .register(registry)).increment();
    }
}
