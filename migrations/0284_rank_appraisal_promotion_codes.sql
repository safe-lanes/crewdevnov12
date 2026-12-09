-- Rank ID conversion, Stage 6: Rank Master codes for Appraisals, Promotions and signed
-- form sections. Adds one code column next to each saved rank name, kept up to date by the
-- shared trigger functions from Stages 3 and 4 (rank_text_codes_sync, and
-- rank_position_codes_sync for the on-board position, which can carry a position number
-- such as 3rd Officer_2). Old text columns stay and are still written on save. Values that
-- are not ranks (for example "Primary Appraiser" or a designation) get no code and are shown
-- exactly as saved. This file changes no data (the backfill is in the next file).

ALTER TABLE appraisal_results_v2 ADD COLUMN IF NOT EXISTS seafarers_rank_code text;
ALTER TABLE appr_appraiser_comments_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE appr_seafarer_comments_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE promotion_reviews_v2 ADD COLUMN IF NOT EXISTS promotion_to_rank_code text;
ALTER TABLE promotion_reviews_v2 ADD COLUMN IF NOT EXISTS selected_position_code text;
ALTER TABLE promo_execution_ledger_v2 ADD COLUMN IF NOT EXISTS from_rank_code text;
ALTER TABLE promo_execution_ledger_v2 ADD COLUMN IF NOT EXISTS to_rank_code text;
ALTER TABLE promo_checklist_progress_v2 ADD COLUMN IF NOT EXISTS verifier_rank_code text;
ALTER TABLE frm_section_signatures ADD COLUMN IF NOT EXISTS signer_rank_code text;
ALTER TABLE frm_section_signatures ADD COLUMN IF NOT EXISTS witness_rank_code text;

DROP TRIGGER IF EXISTS trg_appraisal_results_v2_rank_codes ON appraisal_results_v2;
CREATE TRIGGER trg_appraisal_results_v2_rank_codes
  BEFORE INSERT OR UPDATE ON appraisal_results_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('seafarers_rank', 'seafarers_rank_code');

DROP TRIGGER IF EXISTS trg_appr_appraiser_comments_v2_rank_codes ON appr_appraiser_comments_v2;
CREATE TRIGGER trg_appr_appraiser_comments_v2_rank_codes
  BEFORE INSERT OR UPDATE ON appr_appraiser_comments_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_appr_seafarer_comments_v2_rank_codes ON appr_seafarer_comments_v2;
CREATE TRIGGER trg_appr_seafarer_comments_v2_rank_codes
  BEFORE INSERT OR UPDATE ON appr_seafarer_comments_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_promotion_reviews_v2_rank_codes ON promotion_reviews_v2;
CREATE TRIGGER trg_promotion_reviews_v2_rank_codes
  BEFORE INSERT OR UPDATE ON promotion_reviews_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('promotion_to_rank', 'promotion_to_rank_code');

DROP TRIGGER IF EXISTS trg_promotion_reviews_v2_position_codes ON promotion_reviews_v2;
CREATE TRIGGER trg_promotion_reviews_v2_position_codes
  BEFORE INSERT OR UPDATE ON promotion_reviews_v2
  FOR EACH ROW EXECUTE FUNCTION rank_position_codes_sync('selected_position', 'selected_position_code');

DROP TRIGGER IF EXISTS trg_promo_execution_ledger_v2_rank_codes ON promo_execution_ledger_v2;
CREATE TRIGGER trg_promo_execution_ledger_v2_rank_codes
  BEFORE INSERT OR UPDATE ON promo_execution_ledger_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('from_rank', 'from_rank_code', 'to_rank', 'to_rank_code');

DROP TRIGGER IF EXISTS trg_promo_checklist_progress_v2_rank_codes ON promo_checklist_progress_v2;
CREATE TRIGGER trg_promo_checklist_progress_v2_rank_codes
  BEFORE INSERT OR UPDATE ON promo_checklist_progress_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('verifier_rank', 'verifier_rank_code');

DROP TRIGGER IF EXISTS trg_frm_section_signatures_rank_codes ON frm_section_signatures;
CREATE TRIGGER trg_frm_section_signatures_rank_codes
  BEFORE INSERT OR UPDATE ON frm_section_signatures
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('signer_rank', 'signer_rank_code', 'witness_rank', 'witness_rank_code');
