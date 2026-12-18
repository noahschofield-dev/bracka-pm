CREATE TABLE "issue_project" (
	"issue_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"rank" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issue_project_issue_id_project_id_pk" PRIMARY KEY("issue_id","project_id")
);
--> statement-breakpoint
CREATE TABLE "project_section" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "section_id" uuid;--> statement-breakpoint
ALTER TABLE "issue_project" ADD CONSTRAINT "issue_project_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_project" ADD CONSTRAINT "issue_project_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_project" ADD CONSTRAINT "issue_project_section_id_project_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."project_section"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_section" ADD CONSTRAINT "project_section_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_project_project_id_idx" ON "issue_project" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "issue_project_section_id_idx" ON "issue_project" USING btree ("section_id");--> statement-breakpoint
CREATE UNIQUE INDEX "issue_project_rank_unique_idx" ON "issue_project" USING btree ("rank");--> statement-breakpoint
CREATE INDEX "project_section_project_id_idx" ON "project_section" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_section_id_project_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."project_section"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_section_id_idx" ON "issue" USING btree ("section_id");