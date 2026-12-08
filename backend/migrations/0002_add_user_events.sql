CREATE TABLE "user_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_events_type_check" CHECK ("user_events"."type" IN ('account_created', 'signed_in', 'password_changed', 'session_revoked', 'signed_out_everywhere'))
);
--> statement-breakpoint
ALTER TABLE "user_events" ADD CONSTRAINT "user_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_events_user_id_created_at_id_idx" ON "user_events" USING btree ("user_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);