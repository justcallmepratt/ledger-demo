package dev.justcallmepratt.ledger.events;

import dev.justcallmepratt.ledger.api.dto.Views;
import dev.justcallmepratt.ledger.domain.Account;
import dev.justcallmepratt.ledger.domain.PendingStatus;
import dev.justcallmepratt.ledger.domain.Transfer;
import dev.justcallmepratt.ledger.domain.TransferFlags;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import tools.jackson.core.type.TypeReference;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static dev.justcallmepratt.ledger.events.EventFactoryTest.MAPPER;
import static dev.justcallmepratt.ledger.events.EventFactoryTest.account;
import static dev.justcallmepratt.ledger.events.EventFactoryTest.stored;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class EventSchemaValidatorTest {

    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
    private final EventSchemaValidator strict = new EventSchemaValidator(MAPPER, registry, true);
    private final EventSchemaValidator lenient = new EventSchemaValidator(MAPPER, registry, false);

    private static TransferEventData transferData(TransferFlags flags, PendingStatus status) {
        Account d = account("d").withCounters(0, 10, 0, 0);
        Account c = account("c").withCounters(0, 0, 0, 10);
        return new TransferEventData(Views.transfer(stored(d, c, 10, flags, status)), Views.balance(d),
                Views.balance(c));
    }

    private static Map<String, Object> asMap(Object data) {
        return MAPPER.convertValue(data, new TypeReference<LinkedHashMap<String, Object>>() { });
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> child(Map<String, Object> parent, String key) {
        return (Map<String, Object>) parent.get(key);
    }

    private double violations(EventType type) {
        return registry.counter(EventSchemaValidator.VIOLATIONS_METER, "type", type.shortName()).count();
    }

    @Test
    void validTransferAndAccountPayloadsPass() {
        assertThat(strict.validate(EventType.TRANSFER_CREATED, transferData(TransferFlags.NONE, null))).isEmpty();
        assertThat(strict.validate(EventType.TRANSFER_CREATED,
                transferData(TransferFlags.PENDING, PendingStatus.PENDING))).isEmpty();
        assertThat(strict.validate(EventType.ACCOUNT_CREATED, Views.account(account("Alice wallet")))).isEmpty();
        assertThat(violations(EventType.TRANSFER_CREATED)).isZero();
    }

    @Test
    void aNegativeAmountBreaksTheContractAndStrictModeThrows() {
        Map<String, Object> data = asMap(transferData(TransferFlags.NONE, null));
        child(data, "transfer").put("amount", "-5");

        assertThatThrownBy(() -> strict.validate(EventType.TRANSFER_POSTED, data))
                .isInstanceOf(EventSchemaViolationException.class)
                .hasMessageContaining("transfer.posted")
                .satisfies(e -> assertThat(((EventSchemaViolationException) e).problems()).isNotEmpty());
        assertThat(violations(EventType.TRANSFER_POSTED)).isEqualTo(1.0);
    }

    @Test
    void lenientModeReportsTheProblemsCountsThemAndDoesNotThrow() {
        Map<String, Object> data = asMap(Views.account(account("Bob wallet")));
        data.remove("name");

        List<String> problems = lenient.validate(EventType.ACCOUNT_CREATED, data);

        assertThat(problems).isNotEmpty();
        assertThat(violations(EventType.ACCOUNT_CREATED)).isEqualTo(1.0);
    }

    @Test
    void unknownPropertiesAreRejectedSoTheContractCannotDriftSilently() {
        Map<String, Object> data = asMap(transferData(TransferFlags.NONE, null));
        child(data, "debitAccount").put("surprise", "1");

        assertThat(lenient.validate(EventType.TRANSFER_CREATED, data)).isNotEmpty();
    }

    @Test
    void amountsMustBeDecimalStringsNotNumbers() {
        Map<String, Object> data = asMap(transferData(TransferFlags.NONE, null));
        child(data, "transfer").put("amount", 10);

        assertThat(lenient.validate(EventType.TRANSFER_CREATED, data)).isNotEmpty();
    }

    @Test
    void everyRequiredTransferFieldIsEnforced() {
        for (String field : List.of("id", "debitAccountId", "creditAccountId", "amount", "ledger", "code", "flags",
                "pendingId", "timeoutSeconds", "reference", "seq", "timestamp", "pendingStatus", "expiresAt")) {
            Map<String, Object> data = asMap(transferData(TransferFlags.NONE, null));
            child(data, "transfer").remove(field);
            assertThat(lenient.validate(EventType.TRANSFER_CREATED, data)).as("missing %s", field).isNotEmpty();
        }
    }

    @Test
    void anInvalidPendingStatusIsRejected() {
        Map<String, Object> data = asMap(transferData(TransferFlags.PENDING, PendingStatus.PENDING));
        child(data, "transfer").put("pendingStatus", "WAITING");

        assertThat(lenient.validate(EventType.TRANSFER_CREATED, data)).isNotEmpty();
    }

    @Test
    void timestampsMustBeIsoUtc() {
        Map<String, Object> data = asMap(Views.account(account("Carol wallet")));
        data.put("createdAt", "yesterday");

        assertThat(lenient.validate(EventType.ACCOUNT_CREATED, data)).isNotEmpty();
    }
}
