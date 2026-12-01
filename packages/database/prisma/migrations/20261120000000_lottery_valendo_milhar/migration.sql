ALTER TABLE "lottery_ticket_items"
  DROP CONSTRAINT "lottery_ticket_items_valendo_position_check",
  ADD CONSTRAINT "lottery_ticket_items_valendo_position_check"
    CHECK ("parent_position" IS NULL OR (
      "parent_position" > 0 AND "parent_position" < "position"
      AND "modality" IN ('unidade', 'dezena', 'centena', 'milhar') AND NOT "is_gift"
    ));
