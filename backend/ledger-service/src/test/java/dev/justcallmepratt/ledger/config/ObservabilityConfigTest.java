package dev.justcallmepratt.ledger.config;

import io.micrometer.observation.Observation;
import io.micrometer.observation.ObservationPredicate;
import org.junit.jupiter.api.Test;
import org.springframework.http.server.observation.ServerRequestObservationContext;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;

class ObservabilityConfigTest {

    private final ObservationPredicate predicate = new ObservabilityConfig().skipActuatorRequests();

    private static ServerRequestObservationContext request(String uri) {
        return new ServerRequestObservationContext(new MockHttpServletRequest("GET", uri),
                new MockHttpServletResponse());
    }

    @Test
    void actuatorRequestsAreNotObserved() {
        assertThat(predicate.test("http.server.requests", request("/actuator/prometheus"))).isFalse();
        assertThat(predicate.test("http.server.requests", request("/actuator/health/readiness"))).isFalse();
    }

    @Test
    void apiRequestsAreObserved() {
        assertThat(predicate.test("http.server.requests", request("/api/v1/transfers"))).isTrue();
    }

    @Test
    void otherObservationsAreUnaffected() {
        assertThat(predicate.test("spring.kafka.listener", new Observation.Context())).isTrue();
    }
}
