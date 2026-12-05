/** A client-generated UUID: the idempotency key for accounts and transfers. */
export function newUuid(): string {
  return crypto.randomUUID();
}

/** First 8 characters of a UUID, for compact display next to the full id. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}
