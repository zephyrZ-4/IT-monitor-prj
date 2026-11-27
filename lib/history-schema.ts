export const historySchema=`
CREATE TABLE IF NOT EXISTS ticket_processing_history (
 id BIGSERIAL PRIMARY KEY,
 ticket_id UUID NOT NULL REFERENCES tickets(id),
 ticket_type TEXT NOT NULL, tracking_code TEXT NOT NULL,
 applicant_name TEXT NOT NULL, employee_id TEXT NOT NULL,
 previous_status TEXT, status TEXT NOT NULL, note TEXT NOT NULL,
 handled_by BIGINT REFERENCES admins(id),
 handled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 total_uses_before INTEGER, total_uses_after INTEGER,
 legacy BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS ticket_history_type_time ON ticket_processing_history(ticket_type,handled_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS ticket_history_ticket_time ON ticket_processing_history(ticket_id,handled_at DESC,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ticket_history_legacy ON ticket_processing_history(ticket_id) WHERE legacy;
INSERT INTO ticket_processing_history(ticket_id,ticket_type,tracking_code,applicant_name,employee_id,status,note,handled_by,handled_at,legacy)
 SELECT t.id,t.ticket_type,t.tracking_code,t.applicant_name,t.employee_id,t.status,t.admin_note,t.handled_by,t.updated_at,true
 FROM tickets t WHERE t.handled_by IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ticket_processing_history h WHERE h.ticket_id=t.id)
 ON CONFLICT DO NOTHING;
ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS opinion_jobs_key_time ON opinion_jobs(key_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS opinion_audit_job_time ON opinion_audit(job,created_at DESC,id DESC);
`;
