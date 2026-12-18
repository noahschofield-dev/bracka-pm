INSERT INTO "project" ("name", "key", "icon", "color", "next_number") SELECT 'Bracka', 'BRK', 'folder', '#4f46e5', COALESCE(MAX("number"), 0) + 1 FROM "issue";
--> statement-breakpoint
UPDATE "issue" SET "project_id" = (SELECT "id" FROM "project" WHERE "key" = 'BRK');
