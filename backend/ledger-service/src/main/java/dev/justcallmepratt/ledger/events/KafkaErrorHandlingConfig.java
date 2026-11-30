package dev.justcallmepratt.ledger.events;

import org.apache.kafka.common.TopicPartition;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.FixedBackOff;

/**
 * Poison-message handling for the activity projector. A record whose processing keeps failing
 * is retried a bounded number of times, then published to {@link Topics#ACTIVITY_DLT} (with the
 * original topic, partition, offset and the exception in headers) and the offset is committed,
 * so one bad record cannot stall the partition. Spring Boot applies this {@code CommonErrorHandler}
 * bean to the listener container factory.
 */
@Configuration
@ConditionalOnProperty(name = "ledger.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class KafkaErrorHandlingConfig {

    private static final Logger log = LoggerFactory.getLogger(KafkaErrorHandlingConfig.class);

    @Bean
    public DefaultErrorHandler activityErrorHandler(KafkaTemplate<String, String> template,
            @Value("${ledger.kafka.dlt.max-retries:3}") long maxRetries,
            @Value("${ledger.kafka.dlt.backoff-ms:500}") long backoffMs) {
        // Every dead letter goes to the single DLT partition; the broker picks it (-1), so the
        // original partition number does not have to exist on the DLT.
        DeadLetterPublishingRecoverer recoverer = new DeadLetterPublishingRecoverer(template,
                (record, exception) -> {
                    log.error("Dead-lettering {}-{}@{} after {} retries: {}", record.topic(), record.partition(),
                            record.offset(), maxRetries, exception.toString());
                    return new TopicPartition(Topics.ACTIVITY_DLT, -1);
                });
        return new DefaultErrorHandler(recoverer, new FixedBackOff(backoffMs, maxRetries));
    }
}
