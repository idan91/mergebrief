-- contracts 0.6.3
-- The same index over fewer states: an uncertain attempt is over, so it no
-- longer keeps a reviewer from asking again.
DROP INDEX "combined_attempt_active_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "combined_attempt_active_idx" ON "combined_attempt" USING btree ("brief_id","request_key") WHERE "combined_attempt"."state" in ('waiting', 'dispatching', 'validating');