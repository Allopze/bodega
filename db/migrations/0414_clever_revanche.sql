ALTER TABLE "deliveries" ADD COLUMN "client_submission_id" text;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "client_submission_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_deliveries_client_submission" ON "deliveries" USING btree ("client_submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_receipts_client_submission" ON "receipts" USING btree ("client_submission_id");