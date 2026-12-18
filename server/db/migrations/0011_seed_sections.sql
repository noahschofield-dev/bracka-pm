INSERT INTO "project_section" ("project_id", "name", "position") SELECT "id", 'Untitled section', 0 FROM "project";
--> statement-breakpoint
UPDATE "issue" SET "section_id" = s."id" FROM "project_section" s WHERE s."project_id" = "issue"."project_id" AND "issue"."parent_id" IS NULL;
