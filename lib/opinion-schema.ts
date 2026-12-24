export const opinionSchema = `
CREATE TABLE IF NOT EXISTS opinion_keys (
 id UUID PRIMARY KEY, ticket_id UUID NOT NULL UNIQUE REFERENCES tickets(id),
 code TEXT NOT NULL UNIQUE CHECK(code ~ '^[A-Z0-9]{8}$'),
 total_uses INTEGER NOT NULL CHECK(total_uses BETWEEN 1 AND 100000),
 used_uses INTEGER NOT NULL DEFAULT 0 CHECK(used_uses>=0 AND used_uses<=total_uses),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS opinion_sessions (
 token_hash TEXT PRIMARY KEY, key_id UUID NOT NULL REFERENCES opinion_keys(id),
 expires_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE opinion_keys ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
UPDATE opinion_keys SET expires_at=created_at+interval '7 days' WHERE expires_at IS NULL;
ALTER TABLE opinion_keys ALTER COLUMN expires_at SET DEFAULT (now()+interval '7 days');
ALTER TABLE opinion_keys ALTER COLUMN expires_at SET NOT NULL;
ALTER TABLE opinion_keys ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE opinion_keys ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS opinion_key_management(
 id BIGSERIAL PRIMARY KEY,key_id UUID NOT NULL REFERENCES opinion_keys(id),admin_id BIGINT NOT NULL REFERENCES admins(id),
 before_data JSONB NOT NULL,after_data JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS opinion_key_attempts (ip_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS opinion_attempts_time ON opinion_key_attempts(created_at);
CREATE TABLE IF NOT EXISTS opinion_settings(id INTEGER PRIMARY KEY CHECK(id=1), value JSONB NOT NULL);
INSERT INTO opinion_settings VALUES(1,'[]') ON CONFLICT DO NOTHING;
ALTER TABLE opinion_settings ADD COLUMN IF NOT EXISTS speed TEXT NOT NULL DEFAULT 'medium' CHECK(speed IN ('slow','medium','fast'));
CREATE TABLE IF NOT EXISTS opinion_jobs (
 id UUID PRIMARY KEY, key_id UUID NOT NULL REFERENCES opinion_keys(id), request_id UUID NOT NULL,
 project TEXT NOT NULL, filename TEXT NOT NULL, content_hash TEXT NOT NULL, state TEXT NOT NULL, error TEXT,
 charged BOOLEAN NOT NULL DEFAULT false, row_count INTEGER NOT NULL DEFAULT 0,
 cancelled BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(key_id,request_id)
);
CREATE TABLE IF NOT EXISTS opinion_items (
 job UUID NOT NULL REFERENCES opinion_jobs(id) ON DELETE CASCADE, item TEXT NOT NULL,
 id TEXT, title TEXT NOT NULL DEFAULT '', status TEXT, selected BOOLEAN NOT NULL DEFAULT true,
 state TEXT NOT NULL DEFAULT '待匹配', error TEXT, baseline TEXT, preview JSONB, rule TEXT,
 PRIMARY KEY(job,item)
);
ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS document TEXT;
ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS document_title TEXT;
ALTER TABLE opinion_items ADD COLUMN IF NOT EXISTS matched_type TEXT;
ALTER TABLE opinion_items ADD COLUMN IF NOT EXISTS matched_title TEXT;
ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS checklist_type TEXT;
ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS checklist_title TEXT;
CREATE TABLE IF NOT EXISTS opinion_rows (
 id BIGSERIAL PRIMARY KEY, job UUID NOT NULL REFERENCES opinion_jobs(id) ON DELETE CASCADE,
 item TEXT NOT NULL, value JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS opinion_rows_group ON opinion_rows(job,item);
CREATE TABLE IF NOT EXISTS opinion_backups (
 id BIGSERIAL PRIMARY KEY, job UUID NOT NULL REFERENCES opinion_jobs(id), item TEXT NOT NULL,
 before_data JSONB NOT NULL, after_data JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS opinion_audit (
 id BIGSERIAL PRIMARY KEY, key_id UUID REFERENCES opinion_keys(id), job UUID,
 event TEXT NOT NULL, detail JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS pending_backup BIGINT REFERENCES opinion_backups(id);
ALTER TABLE opinion_items ADD COLUMN IF NOT EXISTS pending_id BIGINT REFERENCES opinion_backups(id);
ALTER TABLE opinion_items ADD COLUMN IF NOT EXISTS retry BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS opinion_pending ON opinion_items(job,pending_id) WHERE pending_id IS NOT NULL;
UPDATE opinion_items i SET pending_id=b.id FROM opinion_jobs j JOIN opinion_backups b ON b.id=j.pending_backup
 WHERE j.id=i.job AND b.job=i.job AND b.item=i.item AND i.pending_id IS NULL;
UPDATE opinion_items SET state='待核验',error=coalesce(error,'上次写入尚未核验') WHERE pending_id IS NOT NULL;
UPDATE opinion_items SET retry=true WHERE error IS NOT NULL AND NOT retry;
UPDATE opinion_jobs SET state='中断',error='服务已重启，请重新预览；写入中项目须先核验' WHERE state IN ('解析中','匹配中','预览中','导入中');
UPDATE opinion_items SET state='需重新预览',preview=NULL,baseline=NULL WHERE state='已预览';
`;
