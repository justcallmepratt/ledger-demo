package dev.justcallmepratt.ledger.events;

import dev.justcallmepratt.ledger.persistence.OutboxRepository;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Exposes how far the Kafka feed is behind the ledger: {@code ledger.outbox.lag.seconds} is the
 * age of the oldest unpublished outbox row (0 when drained) and {@code ledger.outbox.unpublished}
 * the number of such rows. Values are refreshed on a timer, so a scrape never queries the database.
 */
@Component
public class OutboxLagMetrics {

    private static final Logger log = LoggerFactory.getLogger(OutboxLagMetrics.class);

    private final OutboxRepository outbox;
    private final Clock clock;
    private final AtomicLong lagSeconds = new AtomicLong();
    private final AtomicLong unpublished = new AtomicLong();

    public OutboxLagMetrics(OutboxRepository outbox, Clock clock, MeterRegistry registry) {
        this.outbox = outbox;
        this.clock = clock;
        Gauge.builder("ledger.outbox.lag.seconds", lagSeconds, AtomicLong::get)
                .description("Age of the oldest outbox row not yet published to Kafka")
                .register(registry);
        Gauge.builder("ledger.outbox.unpublished", unpublished, AtomicLong::get)
                .description("Outbox rows not yet published to Kafka")
                .register(registry);
    }

    @Scheduled(fixedDelayString = "${ledger.outbox.lag-refresh-ms:5000}")
    public void tick() {
        try {
            refresh();
        } catch (RuntimeException e) {
            log.warn("Could not refresh outbox lag metrics, will retry: {}", e.toString());
        }
    }

    /** Reads the outbox once and updates both gauges. */
    public void refresh() {
        Optional<Instant> oldest = outbox.oldestUnpublishedAt();
        lagSeconds.set(oldest.map(at -> Math.max(0L, Duration.between(at, clock.instant()).toSeconds())).orElse(0L));
        unpublished.set(outbox.countUnpublished());
    }
}
