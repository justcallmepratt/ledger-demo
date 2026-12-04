package dev.justcallmepratt.ledger.events;

import dev.justcallmepratt.ledger.domain.Account;
import dev.justcallmepratt.ledger.persistence.ActivityRepository;
import dev.justcallmepratt.ledger.support.IntegrationTestBase;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.KafkaHeaders;
import org.springframework.kafka.test.EmbeddedKafkaBroker;
import org.springframework.kafka.test.context.EmbeddedKafka;
import org.springframework.test.context.TestPropertySource;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A record the activity projector cannot process is retried a bounded number of times, then
 * lands on the dead-letter topic with its provenance in headers, and the projector carries on
 * with the next record. Records are produced directly (not through the outbox) so this test
 * does not compete with other cached contexts for outbox rows.
 */
@EmbeddedKafka(partitions = 1, bootstrapServersProperty = "spring.kafka.bootstrap-servers")
@TestPropertySource(properties = {
        "ledger.kafka.enabled=true",
        "ledger.kafka.dlt.max-retries=2",
        "ledger.kafka.dlt.backoff-ms=50"
})
class ActivityDeadLetterIntegrationTest extends IntegrationTestBase {

    @Autowired EmbeddedKafkaBroker broker;
    @Autowired KafkaTemplate<String, String> kafka;
    @Autowired EventFactory events;
    @Autowired ActivityRepository activity;

    @Test
    void aPoisonRecordIsDeadLetteredAndTheProjectorKeepsGoing() throws Exception {
        String poison = "{ this is not a CloudEvent";
        String key = "poison-" + UUID.randomUUID();
        kafka.send(Topics.TRANSFERS, key, poison).get(10, TimeUnit.SECONDS);

        ConsumerRecord<String, String> dead = awaitDeadLetter(key);

        assertThat(dead).as("record on the dead-letter topic").isNotNull();
        assertThat(dead.value()).isEqualTo(poison);
        assertThat(header(dead, KafkaHeaders.DLT_ORIGINAL_TOPIC)).isEqualTo(Topics.TRANSFERS);
        assertThat(header(dead, KafkaHeaders.DLT_EXCEPTION_FQCN)).isNotBlank();
        assertThat(header(dead, KafkaHeaders.DLT_EXCEPTION_MESSAGE)).isNotBlank();

        // The partition is not stuck behind the poison record: a valid event is still projected.
        Account account = newAccount();
        var message = events.accountCreated(account, Instant.parse("2026-11-26T08:00:00Z"));
        kafka.send(Topics.ACCOUNTS, message.key(), message.payload()).get(10, TimeUnit.SECONDS);
        assertThat(waitFor(() -> projected(message.eventId()) == 1, 60_000)).as("valid event projected").isTrue();
    }

    private long projected(UUID eventId) {
        return jdbc.sql("SELECT count(*) FROM activity WHERE event_id = :id").param("id", eventId)
                .query(Long.class).single();
    }

    private ConsumerRecord<String, String> awaitDeadLetter(String key) {
        Map<String, Object> props = new HashMap<>();
        props.put("bootstrap.servers", broker.getBrokersAsString());
        props.put("group.id", "test-dlt-reader-" + UUID.randomUUID());
        props.put("auto.offset.reset", "earliest");
        props.put("key.deserializer", StringDeserializer.class);
        props.put("value.deserializer", StringDeserializer.class);
        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(props)) {
            consumer.subscribe(List.of(Topics.ACTIVITY_DLT));
            long deadline = System.currentTimeMillis() + 60_000;
            while (System.currentTimeMillis() < deadline) {
                for (ConsumerRecord<String, String> record : consumer.poll(Duration.ofMillis(500))) {
                    if (key.equals(record.key())) {
                        return record;
                    }
                }
            }
        }
        return null;
    }

    private static String header(ConsumerRecord<String, String> record, String name) {
        var header = record.headers().lastHeader(name);
        return header == null ? null : new String(header.value(), StandardCharsets.UTF_8);
    }
}
