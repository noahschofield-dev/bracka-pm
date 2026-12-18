CREATE TABLE "hierarchy_level" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "issue_type" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"level_id" uuid NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"color" text NOT NULL,
	"position" integer NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "type_id" uuid;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "rank" text;--> statement-breakpoint
ALTER TABLE "issue_type" ADD CONSTRAINT "issue_type_level_id_hierarchy_level_id_fk" FOREIGN KEY ("level_id") REFERENCES "public"."hierarchy_level"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_type_level_id_idx" ON "issue_type" USING btree ("level_id");--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_type_id_issue_type_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."issue_type"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_parent_id_issue_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."issue"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_parent_id_idx" ON "issue" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "issue_type_id_idx" ON "issue" USING btree ("type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "issue_rank_unique_idx" ON "issue" USING btree ("rank");