WITH RECURSIVE tree("id", "depth", "path") AS (
  SELECT "id", 0, ARRAY[]::uuid[] FROM "issue" WHERE "parent_id" IS NULL
  UNION ALL
  SELECT c."id", t."depth" + 1, t."path" || t."id" FROM tree t JOIN "issue" c ON c."parent_id" = t."id"
)
UPDATE "issue" SET "depth" = tree."depth", "path" = tree."path"
FROM tree WHERE tree."id" = "issue"."id" AND tree."depth" > 0;
