import type {PoolClient} from 'pg';
import {encryptPat} from './polarion-secret';
export async function initializeConnectionSettings(db:PoolClient){
 await db.query(`CREATE TABLE IF NOT EXISTS polarion_connection_settings(
  id INTEGER PRIMARY KEY CHECK(id=1),url TEXT NOT NULL,item_id_field TEXT NOT NULL,pat_encrypted TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,target_version INTEGER NOT NULL DEFAULT 1,updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
 );
 CREATE TABLE IF NOT EXISTS polarion_connection_audit(
  id BIGSERIAL PRIMARY KEY,admin_id BIGINT NOT NULL REFERENCES admins(id),version INTEGER NOT NULL,
  url TEXT NOT NULL,item_id_field TEXT NOT NULL,pat_changed BOOLEAN NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now()
 );
 ALTER TABLE polarion_connection_settings ADD COLUMN IF NOT EXISTS svn_url TEXT NOT NULL DEFAULT '';
 ALTER TABLE polarion_connection_settings ADD COLUMN IF NOT EXISTS svn_username TEXT NOT NULL DEFAULT '';
 ALTER TABLE polarion_connection_settings ADD COLUMN IF NOT EXISTS svn_password_encrypted TEXT NOT NULL DEFAULT '';
 ALTER TABLE polarion_connection_audit ADD COLUMN IF NOT EXISTS svn_url TEXT NOT NULL DEFAULT '';
 ALTER TABLE polarion_connection_audit ADD COLUMN IF NOT EXISTS svn_username TEXT NOT NULL DEFAULT '';
 ALTER TABLE polarion_connection_audit ADD COLUMN IF NOT EXISTS svn_password_changed BOOLEAN NOT NULL DEFAULT false;
 ALTER TABLE opinion_jobs ADD COLUMN IF NOT EXISTS connection_version INTEGER NOT NULL DEFAULT 1;
 ALTER TABLE expert_jobs ADD COLUMN IF NOT EXISTS connection_version INTEGER NOT NULL DEFAULT 1;`);
 if(!(await db.query('SELECT 1 FROM polarion_connection_settings WHERE id=1')).rowCount){
  await db.query('INSERT INTO polarion_connection_settings(id,url,item_id_field,pat_encrypted) VALUES(1,$1,$2,$3)',[process.env.POLARION_URL||'',process.env.ITEM_ID_FIELD||'itemId',encryptPat((process.env.POLARION_TOKEN||'').trim())]);
 }
}
