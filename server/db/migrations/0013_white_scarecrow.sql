CREATE TYPE "public"."hierarchy_mode" AS ENUM('strict', 'flexible', 'free');--> statement-breakpoint
CREATE TABLE "hierarchy_scheme" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"mode" "hierarchy_mode" DEFAULT 'strict' NOT NULL,
	"max_depth" integer,
	"depth_labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hierarchy_scheme_max_depth_chk" CHECK ("hierarchy_scheme"."max_depth" is null or ("hierarchy_scheme"."max_depth" between 1 and 50))
);
--> statement-breakpoint
ALTER TABLE "hierarchy_level" ADD COLUMN "scheme_id" uuid;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "scheme_id" uuid;--> statement-breakpoint
ALTER TABLE "hierarchy_level" ADD CONSTRAINT "hierarchy_level_scheme_id_hierarchy_scheme_id_fk" FOREIGN KEY ("scheme_id") REFERENCES "public"."hierarchy_scheme"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_scheme_id_hierarchy_scheme_id_fk" FOREIGN KEY ("scheme_id") REFERENCES "public"."hierarchy_scheme"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hierarchy_level_scheme_id_idx" ON "hierarchy_level" USING btree ("scheme_id");--> statement-breakpoint
CREATE INDEX "project_scheme_id_idx" ON "project" USING btree ("scheme_id");