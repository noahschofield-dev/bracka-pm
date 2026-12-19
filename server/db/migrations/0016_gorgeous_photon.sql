ALTER TABLE "issue" ADD COLUMN "depth" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "path" uuid[] DEFAULT '{}'::uuid[] NOT NULL;