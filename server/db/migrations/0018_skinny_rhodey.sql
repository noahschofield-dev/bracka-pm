CREATE INDEX "issue_path_idx" ON "issue" USING gin ("path");--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_path_depth_chk" CHECK (cardinality("issue"."path") = "issue"."depth");--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_path_parent_chk" CHECK ("issue"."parent_id" IS NOT DISTINCT FROM "issue"."path"["issue"."depth"]);