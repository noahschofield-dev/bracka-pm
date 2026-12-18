INSERT INTO "hierarchy_level" ("name", "position") VALUES ('Epic', 0), ('Standard', 1), ('Sub-task', 2);
--> statement-breakpoint
INSERT INTO "issue_type" ("level_id", "name", "icon", "color", "position", "is_default")
SELECT l."id", t."name", t."icon", t."color", t."position", t."is_default"
FROM (VALUES
  ('Epic', 'Epic', 'lightning', '#7c3aed', 0, false),
  ('Standard', 'Story', 'bookmark-simple', '#16a34a', 0, false),
  ('Standard', 'Task', 'check-square', '#2563eb', 1, true),
  ('Standard', 'Bug', 'bug', '#dc2626', 2, false),
  ('Sub-task', 'Sub-task', 'tree-structure', '#0284c7', 0, false)
) AS t("level", "name", "icon", "color", "position", "is_default")
JOIN "hierarchy_level" l ON l."name" = t."level";
--> statement-breakpoint
UPDATE "issue" SET
  "type_id" = (SELECT "id" FROM "issue_type" WHERE "name" = 'Task'),
  "rank" = r."rank"
FROM (SELECT "id", 'a0' || lpad((row_number() OVER (ORDER BY "number"))::text, 10, '0') || 'V' AS "rank" FROM "issue") r
WHERE "issue"."id" = r."id";
