package dev.justcallmepratt.ledger.config;

import io.micrometer.observation.ObservationPredicate;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.observation.ServerRequestObservationContext;

/** Observability wiring shared by metrics and traces. */
@Configuration
public class ObservabilityConfig {

    /**
     * Keeps actuator calls (Prometheus scrapes every few seconds, Kubernetes probes) out of the
     * request metrics and traces, so they do not drown the API's own traffic.
     */
    @Bean
    public ObservationPredicate skipActuatorRequests() {
        return (name, context) -> !(context instanceof ServerRequestObservationContext request
                && request.getCarrier().getRequestURI().startsWith("/actuator"));
    }
}
