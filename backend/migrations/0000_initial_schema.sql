CREATE TABLE "admin_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"last_seen_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_sessions_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "admin_sessions_token_hash_check" CHECK ("admin_sessions"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "admin_users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"username" varchar(64) NOT NULL,
	"password_hash" varchar(512) NOT NULL,
	"role" text DEFAULT 'admin' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_users_username_key" UNIQUE("username"),
	CONSTRAINT "admin_users_username_check" CHECK ("admin_users"."username" ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
	CONSTRAINT "admin_users_password_hash_check" CHECK ("admin_users"."password_hash" LIKE 'scrypt$%'),
	CONSTRAINT "admin_users_role_check" CHECK ("admin_users"."role" IN ('admin'))
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"message" text NOT NULL,
	"schema_version" smallint DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp (3) with time zone,
	"read_by" varchar(64),
	CONSTRAINT "submissions_name_check" CHECK (char_length("submissions"."name") BETWEEN 2 AND 100 AND "submissions"."name" = btrim("submissions"."name")),
	CONSTRAINT "submissions_email_check" CHECK (char_length("submissions"."email") <= 254 AND "submissions"."email" = lower("submissions"."email") AND "submissions"."email" ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
	CONSTRAINT "submissions_message_check" CHECK (char_length("submissions"."message") BETWEEN 10 AND 2000 AND "submissions"."message" = btrim("submissions"."message")),
	CONSTRAINT "submissions_schema_version_check" CHECK ("submissions"."schema_version" >= 1),
	CONSTRAINT "submissions_read_check" CHECK (("submissions"."read_at" IS NULL) = ("submissions"."read_by" IS NULL) AND char_length("submissions"."read_by") >= 1)
);
--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_user_id_admin_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_sessions_user_id_idx" ON "admin_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "admin_sessions_expires_at_idx" ON "admin_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "submissions_created_at_id_idx" ON "submissions" USING btree ("created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "submissions_email_created_at_idx" ON "submissions" USING btree ("email","created_at" DESC NULLS FIRST);