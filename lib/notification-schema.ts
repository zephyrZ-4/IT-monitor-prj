export const notificationSchema = `
  CREATE TABLE IF NOT EXISTS ticket_submitter_rules (
    ticket_type TEXT PRIMARY KEY,
    restricted BOOLEAN NOT NULL,
    people JSONB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS oa_mail_settings (
    id INTEGER PRIMARY KEY CHECK (id=1),
    oa_url TEXT NOT NULL DEFAULT '',
    platform_url TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    password_encrypted TEXT NOT NULL DEFAULT '',
    default_recipients TEXT[] NOT NULL DEFAULT '{}',
    version INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO oa_mail_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
  CREATE TABLE IF NOT EXISTS oa_mail_recipients (
    oa_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS oa_mail_approver_bindings (
    approver_id BIGINT PRIMARY KEY REFERENCES ticket_approvers(id) ON DELETE CASCADE,
    oa_id TEXT NOT NULL REFERENCES oa_mail_recipients(oa_id)
  );
  CREATE TABLE IF NOT EXISTS oa_mail_rules (
    ticket_type TEXT PRIMARY KEY,
    enabled BOOLEAN NOT NULL,
    recipient_ids TEXT[] NOT NULL DEFAULT '{}'
  );
  CREATE TABLE IF NOT EXISTS oa_mail_templates (
    event TEXT PRIMARY KEY CHECK (event IN ('approval','processing')),
    subject TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS oa_mail_queue (
    id BIGSERIAL PRIMARY KEY,
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    event TEXT NOT NULL CHECK (event IN ('approval','processing')),
    approver_id BIGINT REFERENCES ticket_approvers(id),
    oa_id TEXT REFERENCES oa_mail_recipients(oa_id),
    recipient_name TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','preparing','sending','sent','failed','uncertain','skipped')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_until TIMESTAMPTZ,
    lease_token UUID,
    error TEXT NOT NULL DEFAULT '',
    oa_mail_id TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_oa_mail_ready ON oa_mail_queue(next_attempt_at,id) WHERE state='queued';
  CREATE INDEX IF NOT EXISTS idx_oa_mail_lease ON oa_mail_queue(lease_until) WHERE state IN ('preparing','sending');
  CREATE INDEX IF NOT EXISTS idx_oa_mail_ticket ON oa_mail_queue(ticket_id);
`;
