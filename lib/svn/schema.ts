export const svnSchema = `
  CREATE TABLE IF NOT EXISTS svn_collection (
    id INTEGER PRIMARY KEY CHECK (id=1),
    secret_encrypted TEXT NOT NULL DEFAULT '',
    last_timestamp BIGINT NOT NULL DEFAULT 0,
    last_success TIMESTAMPTZ,
    last_attempt TIMESTAMPTZ,
    accepted INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO svn_collection (id) VALUES (1) ON CONFLICT DO NOTHING;
  CREATE TABLE IF NOT EXISTS svn_repositories (
    name TEXT PRIMARY KEY,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    inventory JSONB,
    error TEXT NOT NULL DEFAULT '',
    collected_at TIMESTAMPTZ,
    manager TEXT NOT NULL DEFAULT '',
    employee_id TEXT NOT NULL DEFAULT ''
  );
`;
