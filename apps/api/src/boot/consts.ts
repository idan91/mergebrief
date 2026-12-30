/**
 * Long enough for a reader who stops to read, and for the 30 second polls of
 * an open page. Under the 4 minutes after which a cloud NAT may drop an idle
 * link and the 5 after which a serverless Postgres suspends.
 */
export const DATABASE_IDLE_TIMEOUT_MS = 3 * 60 * 1000;
