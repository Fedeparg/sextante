-- Fund transfers (traspasos, art. 94 LIRPF): two new lot kinds and the link from the in-leg to its
-- out-leg. Hand-edited after `db:generate`: both CHECKs are added NOT VALID, like 0027, so the
-- migration does not scan or reject production rows written before them; they apply to every
-- new or modified row. Widening a varchar does not rewrite the table.
ALTER TABLE "position_lots" DROP CONSTRAINT "position_lots_kind_check";--> statement-breakpoint
ALTER TABLE "position_lots" ALTER COLUMN "kind" SET DATA TYPE varchar(12);--> statement-breakpoint
ALTER TABLE "position_lots" ADD COLUMN "transfer_source_lot_id" uuid;--> statement-breakpoint
ALTER TABLE "position_lots" ADD CONSTRAINT "position_lots_transfer_source_lot_id_position_lots_id_fk" FOREIGN KEY ("transfer_source_lot_id") REFERENCES "public"."position_lots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "position_lots_transfer_source_idx" ON "position_lots" USING btree ("transfer_source_lot_id") WHERE "position_lots"."transfer_source_lot_id" is not null;--> statement-breakpoint
ALTER TABLE "position_lots" ADD CONSTRAINT "position_lots_transfer_source_check" CHECK (("position_lots"."kind" = 'transfer_in') = ("position_lots"."transfer_source_lot_id" is not null)) NOT VALID;--> statement-breakpoint
ALTER TABLE "position_lots" ADD CONSTRAINT "position_lots_kind_check" CHECK ("position_lots"."kind" in ('buy', 'sell', 'transfer_out', 'transfer_in')) NOT VALID;
