-- Office alert when a crew member sends a change from the crew app. Uses the existing alert
-- engine; switch it off or change its recipients like the other policies.
-- Rollback: DELETE FROM alert_events_v2 WHERE policy_uuid = 'policy-crew-portal-submission';
--           DELETE FROM alert_policies_v2 WHERE apuuid = 'policy-crew-portal-submission';

INSERT INTO alert_policies_v2
  (apuuid, alert_type, enabled, priority, email_enabled, in_app_enabled, thresholds, scope_filters, recipients, created_by_uuid)
VALUES
  ('policy-crew-portal-submission', 'crew_portal_submission', TRUE, 'medium', FALSE, TRUE, '{}', '{}',
   '{"roles": ["admin", "manager"]}', 'system')
ON CONFLICT (apuuid) DO NOTHING;
