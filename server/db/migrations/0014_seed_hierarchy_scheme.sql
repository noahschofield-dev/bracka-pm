INSERT INTO "hierarchy_scheme" ("name", "is_default") VALUES ('Default (Jira-style)', true);
--> statement-breakpoint
UPDATE "hierarchy_level" SET "scheme_id" = (SELECT "id" FROM "hierarchy_scheme" WHERE "is_default");
--> statement-breakpoint
UPDATE "project" SET "scheme_id" = (SELECT "id" FROM "hierarchy_scheme" WHERE "is_default");
