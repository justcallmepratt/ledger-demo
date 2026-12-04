package dev.justcallmepratt.ledger.events;

public final class Topics {

    public static final String TRANSFERS = "ledger.transfers.v1";
    public static final String ACCOUNTS = "ledger.accounts.v1";
    /** Records the activity projector could not process after its bounded retries. */
    public static final String ACTIVITY_DLT = "ledger.activity-projector.dlt.v1";

    private Topics() {
    }
}
