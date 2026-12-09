-- Apply order, correction of 9 Dec 2026 (found by checking the real foreign keys against the numbers of 0292).
--
-- vessel_planning_v2 has two foreign keys to crew_assignments: fk_vessel_planning_crew_assignment and
-- fk_vessel_planning_reliever_assignment (migrations 0219 and 0217, not deferrable). 0292 applied the plan
-- tables (10) before the assignments (20), so a plan row that arrived in the same pull as the assignment
-- it points at was tried first, failed on the foreign key, and waited one cycle in sync_failed_rows.
--
-- Now: people 10, assignments 20, plans 30, plan attachments 40. The Rest Hours numbers do not change:
-- those tables have no foreign key to these.
--
-- Safe to run again. Nothing is deleted.

UPDATE sync_table_config SET apply_order = 30 WHERE table_name = 'vessel_planning_v2';
UPDATE sync_table_config SET apply_order = 40 WHERE table_name = 'vessel_planning_attachments_v2';
