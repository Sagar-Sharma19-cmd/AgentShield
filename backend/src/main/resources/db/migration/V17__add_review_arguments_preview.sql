-- ============================================================
-- V17: Redacted preview of what will be sent, on review_requests
--
-- review_requests.arguments_preview : what the approver sees as "What will be sent", as a JSON object
--                                     {status, entries: [{path, text, hiddenCharacters}], truncated,
--                                      hiddenCharacters, hiddenEntries}.
--                                     Keys and values are REDACTED with every content-inspection detector before they
--                                     are written, and limited in size; whatever was cut is counted. The raw arguments
--                                     are still never stored (args_sha256 is unchanged).
--                                     status: AVAILABLE, NO_ARGUMENTS, UNAVAILABLE (it could not be built) or DISABLED
--                                     (agentshield.review.content-preview.enabled=false).
--                                     NULL means the review was created before V17.
--
-- ${json_type} is jsonb on PostgreSQL and JSON on H2 (see V13). Additive and nullable; existing rows keep NULL.
-- The ML risk model, previously reserved as V17, moves to V18; the M3.4 resource-impact migrations to V19-V21.
-- ============================================================

ALTER TABLE review_requests ADD COLUMN arguments_preview ${json_type};
