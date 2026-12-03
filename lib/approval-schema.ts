export const approvalSchema = `
  CREATE TABLE IF NOT EXISTS ticket_approvers (
    id BIGSERIAL PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT true
  );
  CREATE TABLE IF NOT EXISTS ticket_approver_sessions (
    token_hash TEXT PRIMARY KEY,
    approver_id BIGINT NOT NULL REFERENCES ticket_approvers(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ticket_approver_sessions_account ON ticket_approver_sessions(approver_id);
  CREATE TABLE IF NOT EXISTS ticket_approver_login_attempts (
    username TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_ticket_approver_attempts_username ON ticket_approver_login_attempts(username,created_at);
  CREATE INDEX IF NOT EXISTS idx_ticket_approver_attempts_ip ON ticket_approver_login_attempts(ip_hash,created_at);
  CREATE TABLE IF NOT EXISTS ticket_approval_policies (
    ticket_type TEXT PRIMARY KEY,
    mode TEXT NOT NULL CHECK (mode IN ('none','offline','online')),
    offline_names TEXT[] NOT NULL,
    approver_ids BIGINT[] NOT NULL
  );
  ALTER TABLE tickets ADD COLUMN IF NOT EXISTS approval_state TEXT NOT NULL DEFAULT 'none'
    CHECK (approval_state IN ('none','offline','pending','approved','rejected'));
  ALTER TABLE tickets ADD COLUMN IF NOT EXISTS approval_approver_id BIGINT REFERENCES ticket_approvers(id);
  ALTER TABLE tickets ADD COLUMN IF NOT EXISTS approval_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE tickets ADD COLUMN IF NOT EXISTS approval_note TEXT NOT NULL DEFAULT '';
  ALTER TABLE tickets ADD COLUMN IF NOT EXISTS approval_decided_at TIMESTAMPTZ;
  CREATE INDEX IF NOT EXISTS idx_tickets_approver_status ON tickets(approval_approver_id,approval_state,created_at DESC,id DESC)
    WHERE approval_approver_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS ticket_approval_history (
    id BIGSERIAL PRIMARY KEY,
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    action TEXT NOT NULL CHECK (action IN ('assigned','reassigned','approved','rejected')),
    approver_id BIGINT NOT NULL REFERENCES ticket_approvers(id),
    approver_name TEXT NOT NULL,
    actor_admin_id BIGINT REFERENCES admins(id),
    actor_name TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_ticket_approval_history_ticket ON ticket_approval_history(ticket_id,id);
`;

export const ticketDisplayStatus = `CASE t.approval_state WHEN 'pending' THEN '待审批' WHEN 'rejected' THEN '审批驳回' ELSE t.status END`;
