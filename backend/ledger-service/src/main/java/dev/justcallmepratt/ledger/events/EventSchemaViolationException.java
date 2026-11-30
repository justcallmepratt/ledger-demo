package dev.justcallmepratt.ledger.events;

import java.util.List;

/** Thrown in strict mode when an outgoing event's {@code data} does not match its JSON Schema. */
public class EventSchemaViolationException extends IllegalStateException {

    private final List<String> problems;

    public EventSchemaViolationException(EventType type, List<String> problems) {
        super("Event data for " + type.cloudEventType() + " violates its JSON Schema: " + problems);
        this.problems = List.copyOf(problems);
    }

    public List<String> problems() {
        return problems;
    }
}
