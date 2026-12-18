CREATE TYPE "public"."description_format" AS ENUM('text', 'html');--> statement-breakpoint
CREATE TYPE "public"."issue_priority" AS ENUM('highest', 'high', 'medium', 'low', 'lowest');--> statement-breakpoint
CREATE TABLE "issue_label" (
	"issue_id" uuid NOT NULL,
	"label_id" uuid NOT NULL,
	CONSTRAINT "issue_label_issue_id_label_id_pk" PRIMARY KEY("issue_id","label_id")
);
--> statement-breakpoint
CREATE TABLE "label" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "description_format" "description_format" DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "assignee_id" text;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "reporter_id" text;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "priority" "issue_priority" DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "estimate" integer;--> statement-breakpoint
ALTER TABLE "issue_label" ADD CONSTRAINT "issue_label_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_label" ADD CONSTRAINT "issue_label_label_id_label_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."label"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_label_label_id_idx" ON "issue_label" USING btree ("label_id");--> statement-breakpoint
CREATE UNIQUE INDEX "label_name_key_unique_idx" ON "label" USING btree ("name_key");--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_assignee_id_user_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_reporter_id_user_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_assignee_id_idx" ON "issue" USING btree ("assignee_id");--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_dates_order_chk" CHECK ("issue"."start_date" IS NULL OR "issue"."due_date" IS NULL OR "issue"."due_date" >= "issue"."start_date");--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_estimate_range_chk" CHECK ("issue"."estimate" IS NULL OR ("issue"."estimate" >= 0 AND "issue"."estimate" <= 9999));