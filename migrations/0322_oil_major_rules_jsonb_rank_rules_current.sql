-- oil_major_rules.rules is jsonb (migration 0023), but rank_rules_current() (migration 0288) accepts only text, so
-- every read through liveOilMajorRuleColumns failed with "function rank_rules_current(jsonb) does not exist":
-- GET /api/v2/vessel/oil-major-rules and Check Compliance both answered 500 on every database.
--
-- This adds the jsonb form. It does the same as the text form: the saved rules with every "rankPair" read through
-- rank_pair_current, returned exactly as saved when no rank was ever renamed or nothing changes. The text form stays
-- (a database whose column is text still uses it). Same name, so Postgres picks by the column's type.
--
-- Safe to run again. Nothing is changed in the data.

CREATE OR REPLACE FUNCTION public.rank_rules_current(rules jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  mapped jsonb;
BEGIN
  IF rules IS NULL OR NOT EXISTS (SELECT 1 FROM adm_rank_rename_history_v2) THEN RETURN rules; END IF;
  mapped := rank_json_pairs_current(rules::json)::jsonb;
  IF mapped = rules THEN RETURN rules; END IF;
  RETURN mapped;
END
$fn$;
