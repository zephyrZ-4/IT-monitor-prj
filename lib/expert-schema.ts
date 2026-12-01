export const expertSchema = `
CREATE TABLE IF NOT EXISTS expert_sessions(token_hash TEXT PRIMARY KEY,expires_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS expert_jobs(
 id UUID PRIMARY KEY,owner_hash TEXT NOT NULL REFERENCES expert_sessions(token_hash),request_id UUID NOT NULL,
 employee_id TEXT NOT NULL,reason TEXT NOT NULL,client_ip TEXT NOT NULL,
 project TEXT NOT NULL,document TEXT NOT NULL,document_title TEXT NOT NULL,target_type TEXT NOT NULL,
 filename TEXT NOT NULL,digest TEXT NOT NULL,state TEXT NOT NULL,error TEXT,
 input_rows INTEGER NOT NULL DEFAULT 0,alias_count INTEGER NOT NULL DEFAULT 0,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(owner_hash,request_id)
);
CREATE TABLE IF NOT EXISTS expert_items(
 job UUID NOT NULL REFERENCES expert_jobs(id),item TEXT NOT NULL,plan JSONB NOT NULL,
 selected BOOLEAN NOT NULL DEFAULT false,state TEXT NOT NULL,baseline TEXT,context_hash TEXT,
 before_data JSONB,after_data JSONB,updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(job,item)
);
CREATE TABLE IF NOT EXISTS expert_events(
 id BIGSERIAL PRIMARY KEY,job UUID NOT NULL REFERENCES expert_jobs(id),event TEXT NOT NULL,
 detail JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expert_history_time ON expert_jobs(created_at DESC,id);
CREATE INDEX IF NOT EXISTS expert_history_employee ON expert_jobs(employee_id,created_at DESC);
CREATE INDEX IF NOT EXISTS expert_events_job ON expert_events(job,created_at DESC,id);
ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS client_ip TEXT;
ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;
UPDATE expert_jobs SET state='中断',error='服务已重启，请重新选择工作项后重试；写入中的工作项须核验' WHERE state IN ('解析中','预览中','导入中');
UPDATE expert_items SET state='待导入',baseline=NULL WHERE state IN ('已预览','需重新预览');
UPDATE expert_items SET state='需核验',selected=false WHERE state='写入中';
UPDATE expert_jobs SET state='待导入' WHERE state IN ('待预览','待操作');
UPDATE expert_items SET state='待导入' WHERE state='待预览';
`;
