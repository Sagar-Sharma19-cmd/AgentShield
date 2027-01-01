-- ============================================================
-- V18: Which signed-in operator created, edited and activated a policy version
--
-- V15 stored created_by and activated_by as labels typed by whoever held the shared admin key. With operator sessions
-- (V16) the backend knows who is acting, so their id is stored next to the label.
--
-- policy_versions.created_by_operator_id       : the operator who created the draft.
-- policy_versions.last_edited_by               : label of whoever last edited the draft after it was created.
-- policy_versions.last_edited_by_operator_id   : that operator's id.
-- policy_versions.last_edited_at               : when. (updated_at also changes on activation, so it cannot be used.)
-- policy_activations.activated_by_operator_id  : the operator who activated or rolled back.
--
-- An operator id is NULL when the admin key was used and on rows written before V18: the person is not known, only the
-- typed label. The last_edited_* columns are NULL when the draft was never edited, and on rows written before V18.
-- The four-eyes rule (agentshield.policy.four-eyes.enabled) compares these ids, never the labels.
--
-- The ids have no foreign key, like audit_logs.registered_agent_id: they are a historical record and must not change or
-- block anything if an account is ever removed.
-- The ML risk model, previously reserved as V18, moves to V19; the M3.4 resource-impact migrations to V20-V22.
-- Additive and nullable only; existing rows are not changed. Portable SQL for PostgreSQL and H2, like V1-V17.
-- ============================================================

ALTER TABLE policy_versions ADD COLUMN created_by_operator_id UUID;
ALTER TABLE policy_versions ADD COLUMN last_edited_by VARCHAR(100);
ALTER TABLE policy_versions ADD COLUMN last_edited_by_operator_id UUID;
ALTER TABLE policy_versions ADD COLUMN last_edited_at TIMESTAMP(6) WITH TIME ZONE;
ALTER TABLE policy_activations ADD COLUMN activated_by_operator_id UUID;
