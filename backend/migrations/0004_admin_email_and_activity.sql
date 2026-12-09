ALTER TABLE "admin_users" ADD COLUMN "email" text;--> statement-breakpoint
CREATE INDEX "submissions_read_at_id_idx" ON "submissions" USING btree ("read_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "submissions"."read_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "user_events_created_at_id_idx" ON "user_events" USING btree ("created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_email_key" UNIQUE("email");--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_email_check" CHECK ("admin_users"."email" IS NULL OR (char_length("admin_users"."email") <= 254 AND "admin_users"."email" = lower("admin_users"."email") AND "admin_users"."email" ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'));