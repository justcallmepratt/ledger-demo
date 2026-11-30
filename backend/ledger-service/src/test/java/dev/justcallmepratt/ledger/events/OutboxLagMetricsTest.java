package dev.justcallmepratt.ledger.events;

import dev.justcallmepratt.ledger.persistence.OutboxRepository;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class OutboxLagMetricsTest {

    private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");

    private final OutboxRepository outbox = mock(OutboxRepository.class);
    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
    private final OutboxLagMetrics metrics = new OutboxLagMetrics(outbox, Clock.fixed(NOW, ZoneOffset.UTC), registry);

    private double lag() {
        return registry.get("ledger.outbox.lag.seconds").gauge().value();
    }

    private double unpublished() {
        return registry.get("ledger.outbox.unpublished").gauge().value();
    }

    @Test
    void lagIsTheAgeOfTheOldestUnpublishedRow() {
        when(outbox.oldestUnpublishedAt()).thenReturn(Optional.of(NOW.minusSeconds(42)));
        when(outbox.countUnpublished()).thenReturn(7L);

        metrics.refresh();

        assertThat(lag()).isEqualTo(42.0);
        assertThat(unpublished()).isEqualTo(7.0);
    }

    @Test
    void aDrainedOutboxHasNoLag() {
        when(outbox.oldestUnpublishedAt()).thenReturn(Optional.empty());
        when(outbox.countUnpublished()).thenReturn(0L);

        metrics.refresh();

        assertThat(lag()).isZero();
        assertThat(unpublished()).isZero();
    }

    @Test
    void aRowDatedInTheFutureNeverGivesNegativeLag() {
        when(outbox.oldestUnpublishedAt()).thenReturn(Optional.of(NOW.plusSeconds(5)));

        metrics.refresh();

        assertThat(lag()).isZero();
    }

    @Test
    void aFailingRefreshKeepsTheLastValuesAndDoesNotThrow() {
        when(outbox.oldestUnpublishedAt()).thenReturn(Optional.of(NOW.minusSeconds(10)));
        when(outbox.countUnpublished()).thenReturn(3L);
        metrics.refresh();
        when(outbox.oldestUnpublishedAt()).thenThrow(new IllegalStateException("database down"));

        metrics.tick();

        assertThat(lag()).isEqualTo(10.0);
        assertThat(unpublished()).isEqualTo(3.0);
    }
}
