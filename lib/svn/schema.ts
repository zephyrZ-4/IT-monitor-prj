export const svnSchema = `
  CREATE TABLE IF NOT EXISTS svn_collection (
    id INTEGER PRIMARY KEY,
    secret_encrypted TEXT NOT NULL DEFAULT '',
    last_timestamp BIGINT NOT NULL DEFAULT 0,
    last_success TIMESTAMPTZ,
    last_attempt TIMESTAMPTZ,
    accepted INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0
  );
  -- The original single source always had id 1. Keep its key and collection history.
  ALTER TABLE svn_collection DROP CONSTRAINT IF EXISTS svn_collection_id_check;
  CREATE SEQUENCE IF NOT EXISTS svn_source_id_seq START WITH 2;
  ALTER TABLE svn_collection ALTER COLUMN id SET DEFAULT nextval('svn_source_id_seq'),
    ADD COLUMN IF NOT EXISTS label TEXT NOT NULL DEFAULT '主服务器',
    ADD COLUMN IF NOT EXISTS base_url TEXT NOT NULL DEFAULT 'svn://192.168.3.14',
    ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE;
  CREATE UNIQUE INDEX IF NOT EXISTS svn_source_label ON svn_collection(label);
  CREATE UNIQUE INDEX IF NOT EXISTS svn_source_url ON svn_collection(base_url);
  INSERT INTO svn_collection (id) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM svn_collection WHERE id=1);
  CREATE TABLE IF NOT EXISTS svn_repositories (
    source_id INTEGER NOT NULL REFERENCES svn_collection(id),
    name TEXT NOT NULL,
    PRIMARY KEY(source_id, name),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    inventory JSONB,
    error TEXT NOT NULL DEFAULT '',
    collected_at TIMESTAMPTZ,
    manager TEXT NOT NULL DEFAULT '',
    employee_id TEXT NOT NULL DEFAULT ''
  );
  DO $migration$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='svn_repositories'::regclass
      AND attname='source_id' AND NOT attisdropped) THEN
      ALTER TABLE svn_repositories ADD COLUMN source_id INTEGER NOT NULL DEFAULT 1 REFERENCES svn_collection(id);
      ALTER TABLE svn_repositories DROP CONSTRAINT svn_repositories_pkey,
        ADD PRIMARY KEY (source_id, name), ALTER COLUMN source_id DROP DEFAULT;
    END IF;
  END $migration$;
`;
