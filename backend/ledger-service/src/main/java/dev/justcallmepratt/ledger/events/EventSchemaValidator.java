package dev.justcallmepratt.ledger.events;

import com.networknt.schema.InputFormat;
import com.networknt.schema.Schema;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SpecificationVersion;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.List;

/**
 * Validates the {@code data} of every outgoing CloudEvent against the JSON Schema in
 * {@code schemas/} (the same files are registered in the schema registry, see ops/apicurio).
 * Strict mode (tests, CI) throws so a payload that drifts from the contract fails fast. Lenient
 * mode (default, production) never blocks a ledger write: it logs at ERROR and increments
 * {@code ledger.events.schema.violations} instead.
 */
@Component
public class EventSchemaValidator {

    static final String TRANSFER_SCHEMA = "schemas/transfer-event-data.v1.schema.json";
    static final String ACCOUNT_SCHEMA = "schemas/account-event-data.v1.schema.json";
    static final String VIOLATIONS_METER = "ledger.events.schema.violations";

    private static final Logger log = LoggerFactory.getLogger(EventSchemaValidator.class);

    private final JsonMapper mapper;
    private final MeterRegistry registry;
    private final boolean strict;
    private final Schema transferSchema;
    private final Schema accountSchema;

    public EventSchemaValidator(JsonMapper mapper, MeterRegistry registry,
                                @Value("${ledger.events.schema-validation.strict:false}") boolean strict) {
        this.mapper = mapper;
        this.registry = registry;
        this.strict = strict;
        SchemaRegistry schemas = SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_2020_12);
        this.transferSchema = load(schemas, TRANSFER_SCHEMA);
        this.accountSchema = load(schemas, ACCOUNT_SCHEMA);
    }

    /**
     * Checks {@code data} against the schema for {@code type}. Returns the problems found (empty
     * when valid); in strict mode a non-empty result is thrown instead.
     */
    public List<String> validate(EventType type, Object data) {
        String json = mapper.writeValueAsString(data);
        Schema schema = type == EventType.ACCOUNT_CREATED ? accountSchema : transferSchema;
        List<String> problems = schema.validate(json, InputFormat.JSON).stream()
                .map(error -> error.getMessage()).toList();
        if (problems.isEmpty()) {
            return problems;
        }
        registry.counter(VIOLATIONS_METER, "type", type.shortName()).increment();
        if (strict) {
            throw new EventSchemaViolationException(type, problems);
        }
        log.error("Outgoing {} event violates its JSON Schema (sent anyway): {}", type.cloudEventType(), problems);
        return problems;
    }

    private static Schema load(SchemaRegistry schemas, String resource) {
        try (InputStream in = EventSchemaValidator.class.getClassLoader().getResourceAsStream(resource)) {
            if (in == null) {
                throw new IllegalStateException("JSON Schema not on the classpath: " + resource);
            }
            return schemas.getSchema(in, InputFormat.JSON);
        } catch (IOException e) {
            throw new UncheckedIOException("could not read JSON Schema " + resource, e);
        }
    }
}
