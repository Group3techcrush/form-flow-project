CREATE TABLE "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"user_id" uuid NOT NULL,
	"user_agent_label" varchar(64) DEFAULT 'Unknown browser' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp (3) with time zone NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "user_sessions_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "user_sessions_token_hash_check" CHECK ("user_sessions"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "user_sessions_user_agent_label_check" CHECK (char_length("user_sessions"."user_agent_label") BETWEEN 1 AND 64 AND "user_sessions"."user_agent_label" = btrim("user_sessions"."user_agent_label"))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"password_hash" varchar(512) NOT NULL,
	"role" text DEFAULT 'user' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"email_verified_at" timestamp (3) with time zone,
	"last_login_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_key" UNIQUE("email"),
	CONSTRAINT "users_email_check" CHECK (char_length("users"."email") <= 254 AND "users"."email" = lower("users"."email") AND "users"."email" ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
	CONSTRAINT "users_display_name_check" CHECK (char_length("users"."display_name") BETWEEN 2 AND 100 AND "users"."display_name" = btrim("users"."display_name")),
	CONSTRAINT "users_password_hash_check" CHECK ("users"."password_hash" LIKE 'scrypt$%'),
	CONSTRAINT "users_role_check" CHECK ("users"."role" IN ('user'))
);
--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_sessions_expires_at_idx" ON "user_sessions" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "submissions_user_id_created_at_id_idx" ON "submissions" USING btree ("user_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);