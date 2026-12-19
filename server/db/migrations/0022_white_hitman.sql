CREATE TABLE "workflow_transition" (
	"from_status_id" uuid NOT NULL,
	"to_status_id" uuid NOT NULL,
	CONSTRAINT "workflow_transition_from_status_id_to_status_id_pk" PRIMARY KEY("from_status_id","to_status_id")
);
--> statement-breakpoint
ALTER TABLE "workflow" ADD COLUMN "enforce_transitions" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_transition" ADD CONSTRAINT "workflow_transition_from_status_id_workflow_status_id_fk" FOREIGN KEY ("from_status_id") REFERENCES "public"."workflow_status"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_transition" ADD CONSTRAINT "workflow_transition_to_status_id_workflow_status_id_fk" FOREIGN KEY ("to_status_id") REFERENCES "public"."workflow_status"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workflow_transition_to_status_id_idx" ON "workflow_transition" USING btree ("to_status_id");