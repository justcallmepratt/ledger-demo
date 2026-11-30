package dev.justcallmepratt.ledger.app;

import dev.justcallmepratt.ledger.domain.Account;
import dev.justcallmepratt.ledger.domain.Transfer;
import dev.justcallmepratt.ledger.domain.TransferResult;
import dev.justcallmepratt.ledger.events.OutboxLagMetrics;
import dev.justcallmepratt.ledger.support.IntegrationTestBase;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.tracing.Span;
import io.micrometer.tracing.Tracer;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;

import java.time.Duration;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The custom meters the Grafana dashboard reads, against a real database, and trace ids in the log context. */
@AutoConfigureTracing(export = false)
class ObservabilityIntegrationTest extends IntegrationTestBase {

    @Autowired MeterRegistry registry;
    @Autowired OutboxLagMetrics outboxLag;
    @Autowired Tracer tracer;

    private double transfers(String result) {
        var counter = registry.find("ledger.transfers").tag("result", result).counter();
        return counter == null ? 0.0 : counter.count();
    }

    @Test
    void everyTransferOutcomeIsCountedByResultCode() {
        double created = transfers("created");
        double exists = transfers("exists");
        double rejected = transfers("accounts_must_be_different");
        Account a = newAccount();
        Account b = newAccount();
        Transfer t = single(a, b, 100);

        assertThat(transferService.submit(t).code()).isEqualTo(TransferResult.CREATED);
        assertThat(transferService.submit(t).code()).isEqualTo(TransferResult.EXISTS);
        assertThat(transferService.submit(single(a, a, 5)).code())
                .isEqualTo(TransferResult.ACCOUNTS_MUST_BE_DIFFERENT);

        assertThat(transfers("created") - created).isEqualTo(1.0);
        assertThat(transfers("exists") - exists).isEqualTo(1.0);
        assertThat(transfers("accounts_must_be_different") - rejected).isEqualTo(1.0);
    }

    @Test
    void aBatchCountsEveryItemIncludingAnOpenChain() {
        double created = transfers("created");
        double open = transfers("linked_event_chain_open");
        double failed = transfers("linked_event_failed");
        Account a = newAccount();
        Account b = newAccount();

        List<TransferService.ItemResult> results = transferService.submitBatch(
                List.of(single(a, b, 1), linked(single(a, b, 2)), linked(single(a, b, 3))));

        assertThat(results).extracting(TransferService.ItemResult::code).containsExactly(TransferResult.CREATED,
                TransferResult.LINKED_EVENT_FAILED, TransferResult.LINKED_EVENT_CHAIN_OPEN);
        assertThat(transfers("created") - created).isEqualTo(1.0);
        assertThat(transfers("linked_event_failed") - failed).isEqualTo(1.0);
        assertThat(transfers("linked_event_chain_open") - open).isEqualTo(1.0);
    }

    @Test
    void outboxLagGrowsWithTheOldestUnpublishedRowAndDrainsToZero() {
        Account a = newAccount();
        Account b = newAccount();
        transferService.submit(single(a, b, 10));
        clock.advance(Duration.ofSeconds(90));

        outboxLag.refresh();

        // two account.created events and one transfer.created event wait for a publisher (Kafka is off here)
        assertThat(registry.get("ledger.outbox.unpublished").gauge().value()).isEqualTo(3.0);
        assertThat(registry.get("ledger.outbox.lag.seconds").gauge().value()).isEqualTo(90.0);

        jdbc.sql("UPDATE outbox SET published_at = :at").param("at", java.time.OffsetDateTime.now()).update();
        outboxLag.refresh();

        assertThat(registry.get("ledger.outbox.unpublished").gauge().value()).isZero();
        assertThat(registry.get("ledger.outbox.lag.seconds").gauge().value()).isZero();
    }

    @Test
    void theTraceIdIsInTheLogContextWhileASpanIsActive() {
        Span span = tracer.nextSpan().name("observability-test").start();
        try (Tracer.SpanInScope ignored = tracer.withSpan(span)) {
            assertThat(MDC.get("traceId")).isEqualTo(span.context().traceId()).isNotBlank();
            assertThat(MDC.get("spanId")).isEqualTo(span.context().spanId()).isNotBlank();
        } finally {
            span.end();
        }
    }
}
