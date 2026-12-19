INSERT INTO "workflow" ("name", "is_default") VALUES ('Default', true);
--> statement-breakpoint
INSERT INTO "workflow_status" ("workflow_id", "name", "category", "color", "position")
SELECT w."id", s."name", s."category"::"status_category", s."color", s."position"
FROM "workflow" w
CROSS JOIN (VALUES
  ('To do', 'todo', '#475569', 0),
  ('In progress', 'in_progress', '#2563eb', 1),
  ('Done', 'done', '#16a34a', 2)
) AS s("name", "category", "color", "position")
WHERE w."is_default";
--> statement-breakpoint
UPDATE "project" SET "workflow_id" = (SELECT "id" FROM "workflow" WHERE "is_default");
--> statement-breakpoint
UPDATE "issue" SET
  "status_id" = s."id",
  "completed_at" = CASE WHEN "issue"."status" = 'done' THEN "issue"."updated_at" END
FROM "workflow_status" s
WHERE s."category"::text = "issue"."status"::text;
