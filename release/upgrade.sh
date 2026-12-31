#!/usr/bin/env bash
# The release packager replaces the revision placeholder; no credentials are bundled.
set -Eeuo pipefail
umask 077
VERSION=0.7.1
IMAGE=cluster-monitor:$VERSION
RELEASE_COMMIT=__RELEASE_COMMIT__
PACKAGE_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
WEB_SERVICE=${WEB_SERVICE:-web}
DB_SERVICE=${DB_SERVICE:-db}
HEALTH_TIMEOUT=${HEALTH_TIMEOUT:-90}
die(){ printf 'ERROR: %s\n' "$*" >&2; exit 1; }
[[ $# -le 1 ]] || die 'Usage: bash upgrade.sh [original-deployment-directory-or-compose-file]'
for utility in docker python3 sha256sum gzip; do command -v "$utility" >/dev/null || die "Missing utility: $utility"; done
[[ $(uname -m) == x86_64 || $(uname -m) == amd64 ]] || die 'Linux amd64 is required'
[[ $HEALTH_TIMEOUT =~ ^[0-9]+$ && $HEALTH_TIMEOUT -ge 10 && $HEALTH_TIMEOUT -le 300 ]] || die 'HEALTH_TIMEOUT must be 10-300 seconds'
[[ $RELEASE_COMMIT =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || die 'Use upgrade.sh from the complete release ZIP'
if docker compose version >/dev/null 2>&1; then COMPOSE=(docker compose); UP_OPTIONS=(--no-deps --pull never)
elif command -v docker-compose >/dev/null && docker-compose version >/dev/null 2>&1; then COMPOSE=(docker-compose); UP_OPTIONS=(--no-deps)
else die 'Docker Compose V2 or docker-compose 1.29+ is required'; fi
(cd "$PACKAGE_DIR" && sha256sum -c SHA256SUMS.txt)
ARCHIVE="$PACKAGE_DIR/cluster-monitor-web-$VERSION-linux-amd64.tar.gz"
gzip -t "$ARCHIVE"

# Discover the original project from Docker labels, never from the folder name.
LOCATION=$(python3 - "${1:-}" "$WEB_SERVICE" "$DB_SERVICE" <<'PY'
import json,os,re,subprocess,sys
from pathlib import Path
argument,web,db=sys.argv[1:]
for value in (web,db):
 if not re.fullmatch(r'[A-Za-z0-9_-]+',value):raise SystemExit('Invalid service name')
explicit=os.environ.get('CLUSTER_MONITOR_PROJECT') or os.environ.get('COMPOSE_PROJECT_NAME')
if explicit and not re.fullmatch(r'[a-z0-9][a-z0-9_-]*',explicit):raise SystemExit('Invalid Compose project name')
target=None;specified=None
if argument:
 path=Path(argument).resolve()
 if path.is_file():target=path.parent;specified=path
 elif path.is_dir():target=path
 else:raise SystemExit('Deployment path does not exist: '+str(path))
elif Path('.env').is_file():target=Path.cwd().resolve()
if target and not (target/'.env').is_file():raise SystemExit('The specified original deployment has no .env: '+str(target))
def containers(service):
 ids=subprocess.check_output(['docker','ps','-aq','--filter','label=com.docker.compose.service='+service],universal_newlines=True).split()
 return json.loads(subprocess.check_output(['docker','inspect',*ids],universal_newlines=True)) if ids else []
webs=containers(web);databases=containers(db);candidates=[]
for item in webs:
 labels=item.get('Config',{}).get('Labels') or {};project=labels.get('com.docker.compose.project')
 if not project or (explicit and explicit!=project):continue
 directory=labels.get('com.docker.compose.project.working_dir','')
 config=labels.get('com.docker.compose.project.config_files','')
 if ',' in config:continue
 source=Path(config).resolve() if config else None
 directory=Path(directory).resolve() if directory else source.parent if source else None
 if target and directory!=target and (not source or source.parent!=target):continue
 if not directory or not (directory/'.env').is_file():continue
 matching=[d for d in databases if (d.get('Config',{}).get('Labels') or {}).get('com.docker.compose.project')==project and d.get('State',{}).get('Running')]
 if len(matching)!=1:continue
 candidates.append((item,matching[0],project,directory,source))
if len(candidates)!=1:
 names=', '.join(sorted({v[2] for v in candidates})) or 'none'
 raise SystemExit('Cannot uniquely identify the existing Web/PostgreSQL pair (projects: '+names+'). Pass the ORIGINAL directory, e.g. bash upgrade.sh /opt/cluster-monitor/cluster-monitor-main; set CLUSTER_MONITOR_PROJECT only when needed. No containers were changed.')
item,database,project,directory,source=candidates[0]
directory=target or directory
configured=os.environ.get('COMPOSE_FILE','')
if configured and ':' in configured:raise SystemExit('Multiple COMPOSE_FILE inputs require the manual procedure')
file=specified or ((directory/configured).resolve() if configured else source)
if not file:
 file=next((directory/name for name in ('compose.yaml','compose.yml','docker-compose.yml','docker-compose.yaml') if (directory/name).is_file()),None)
if not file or not file.is_file():raise SystemExit('Original Compose file not found')
if source and source.is_file() and file.resolve()!=source.resolve():raise SystemExit('The supplied Compose file differs from the original container labels; use the original file')
if file.is_symlink() or (directory/'.env').is_symlink():raise SystemExit('Symlink configuration requires the manual procedure')
health=database['State'].get('Health',{}).get('Status','running')
if health not in ('running','healthy'):raise SystemExit('The original PostgreSQL container is '+health+'; it was not replaced or started')
for value in (str(directory),str(file),project,database['Id'],item['Id']):
 if any(ord(c)<32 for c in value):raise SystemExit('Control characters in deployment metadata')
 print(value)
PY
) || die 'Original deployment discovery failed; use the directory shown in the usage above'
mapfile -t ORIGINAL <<< "$LOCATION"
DEPLOY_DIR=${ORIGINAL[0]}; FILE=${ORIGINAL[1]}; PROJECT=${ORIGINAL[2]}
DB_ID=${ORIGINAL[3]}; WEB_ID=${ORIGINAL[4]}
compose(){ "${COMPOSE[@]}" -p "$PROJECT" --project-directory "$DEPLOY_DIR" --env-file "$DEPLOY_DIR/.env" -f "$FILE" "$@"; }
cd -- "$DEPLOY_DIR"
LOCK="$DEPLOY_DIR/.cluster-monitor-upgrade.lock"
mkdir "$LOCK" 2>/dev/null || die "Another upgrade is running, or its lock remains: $LOCK"
ACTIVATED=0; REPLACED=0; BACKUP=''; STAGE='checking the original deployment'; VERIFY_FILE=''
cleanup(){
 code=$?;trap - EXIT INT TERM
 if [[ -n $VERIFY_FILE ]]; then docker exec "$DB_ID" rm -f -- "$VERIFY_FILE" >/dev/null 2>&1 || true; fi
 if [[ $code -ne 0 ]]; then
  printf 'ERROR: Upgrade stopped during %s (exit %s).\n' "$STAGE" "$code" >&2
  if [[ -n $BACKUP ]]; then printf 'Backup directory: %s\n' "$BACKUP" >&2; fi
  if [[ $REPLACED == 0 ]]; then printf 'Web replacement was not started; the original deployment is unchanged.\n' >&2; fi
 fi
 if [[ $code -ne 0 && $ACTIVATED == 1 ]]; then
  printf 'Upgrade failed; restoring the previous Web image. Backup: %s\n' "$BACKUP" >&2
  bash "$BACKUP/rollback.sh" || printf 'Automatic rollback failed; use the backup and inspect Docker logs.\n' >&2
 fi
 rmdir "$LOCK" 2>/dev/null || true
 exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
compose config --quiet
[[ $(compose ps -q "$DB_SERVICE") == "$DB_ID" ]] || die 'Compose does not resolve to the ORIGINAL PostgreSQL container; nothing was replaced'
[[ $(compose ps -q "$WEB_SERVICE") == "$WEB_ID" ]] || die 'Compose does not resolve to the ORIGINAL Web container; nothing was replaced'
printf 'Original deployment: %s\nCompose project: %s\n' "$DEPLOY_DIR" "$PROJECT"
sql(){ docker exec "$DB_ID" sh -c 'exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$1"' sh "$1"; }
for table in opinion_jobs expert_jobs; do
 if [[ $(sql "SELECT to_regclass('public.$table') IS NOT NULL") == t ]]; then
  [[ $(sql "SELECT count(*) FROM $table WHERE state IN ('解析中','匹配中','预览中','导入中')") == 0 ]] || die 'A batch job is running; wait for it to finish before upgrading'
 fi
done
if docker top "$WEB_ID" | grep -E '[c]li\.py (convert|convert-table|finalize)' >/dev/null; then die 'A document conversion is running; wait for it to finish'; fi
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP="$DEPLOY_DIR/backups/upgrade-$VERSION-$STAMP-$$"
mkdir -p "$BACKUP"
cp -p "$FILE" "$BACKUP/compose.yaml"
cp -p .env "$BACKUP/env-before"
docker inspect "$WEB_ID" > "$BACKUP/web-before.json"
docker inspect "$DB_ID" > "$BACKUP/db-before.json"
printf '%s\n' "$PROJECT" > "$BACKUP/compose-project.txt"
printf '%s\n' "$FILE" > "$BACKUP/compose-path.txt"
printf '%s\n' "$DEPLOY_DIR" > "$BACKUP/deploy-directory.txt"

python3 - "$FILE" "$BACKUP" "$WEB_SERVICE" "$IMAGE" <<'PY'
import json,re,secrets,sys
from pathlib import Path
file,backup,service,image=Path(sys.argv[1]),Path(sys.argv[2]),sys.argv[3],sys.argv[4]
text=file.read_text(encoding='utf-8-sig');lines=text.splitlines()
def replace_image(lines,image):
 services=next((i for i,s in enumerate(lines) if re.fullmatch(r'services:\s*(?:#.*)?',s)),None)
 if services is None:raise SystemExit('Unsupported Compose services layout')
 start=None
 for i in range(services+1,len(lines)):
  s=lines[i]
  if s.strip() and not s.lstrip().startswith('#') and not s.startswith(' '):break
  match=re.fullmatch(r'( +)'+re.escape(service)+r':\s*(?:#.*)?',s)
  if match:start=i;indent=len(match[1]);break
 if start is None:raise SystemExit('Web service not found in original Compose')
 end=next((i for i in range(start+1,len(lines)) if lines[i].strip() and not lines[i].lstrip().startswith('#') and len(lines[i])-len(lines[i].lstrip())<=indent),len(lines))
 block=lines[start:end]
 if any(re.match(r'^\s*<<:',s) for s in block):raise SystemExit('YAML anchor inheritance requires the manual procedure')
 children=[len(s)-len(s.lstrip()) for s in block[1:] if s.strip() and not s.lstrip().startswith('#')]
 width=min(children) if children else indent+2;child=' '*width
 images=[i for i,s in enumerate(block) if re.match('^'+child+r'image\s*:',s)]
 if len(images)>1:raise SystemExit('Multiple Web image declarations')
 if images:block[images[0]]=child+'image: '+image
 else:block.insert(1,child+'image: '+image)
 return start,end,block,child,width
start,end,block,child,width=replace_image(lines,image)
original=json.loads((backup/'web-before.json').read_text())[0]
runtime=next((s.split('=',1)[1] for s in original['Config'].get('Env',[]) if s.startswith('POLARION_SETTINGS_KEY=')),'')
envlines=(backup/'env-before').read_text(encoding='utf-8-sig').splitlines()
keys=[s for s in envlines if re.match(r'^\s*(?:export\s+)?POLARION_SETTINGS_KEY\s*=',s)]
if len(keys)>1:raise SystemExit('Duplicate POLARION_SETTINGS_KEY values; original settings were not changed')
raw=keys[0].split('=',1)[1].strip() if keys else ''
if raw in ('""',"''") or raw.startswith('#'):raw=''
match=re.fullmatch(r'''(['"]?)([a-fA-F0-9]{64})\1(?:\s+#.*)?''',raw) if raw else None
if raw and not match:raise SystemExit('Invalid existing encryption key in .env; it will not be overwritten')
stored=match[2] if match else ''
if runtime and not re.fullmatch(r'[a-fA-F0-9]{64}',runtime):raise SystemExit('Invalid running encryption key; it will not be overwritten')
if runtime and stored and runtime.lower()!=stored.lower():raise SystemExit('Running encryption key and .env differ; neither was overwritten')
key=runtime or stored or secrets.token_hex(32)
if not stored:
 envlines=[s for s in envlines if not re.match(r'^\s*(?:export\s+)?POLARION_SETTINGS_KEY\s*=',s)]
 envlines.append('POLARION_SETTINGS_KEY='+key)
envs=[i for i,s in enumerate(block) if re.match('^'+child+r'environment\s*:',s)]
if len(envs)>1:raise SystemExit('Multiple Web environment declarations')
if envs:
 idx=envs[0]
 if not re.fullmatch(child+r'environment:\s*(?:#.*)?',block[idx]):raise SystemExit('Inline environment syntax requires the manual procedure')
 stop=next((i for i in range(idx+1,len(block)) if block[i].strip() and not block[i].lstrip().startswith('#') and len(block[i])-len(block[i].lstrip())<=width),len(block))
 values=block[idx+1:stop];items=[s for s in values if s.strip() and not s.lstrip().startswith('#')]
 entry=' '*(min(len(s)-len(s.lstrip()) for s in items) if items else width+2)
 is_list=bool(items and items[0].lstrip().startswith('- '))
 existing=[i for i in range(idx+1,stop) if re.match(r'^\s*(?:-\s*)?POLARION_SETTINGS_KEY\s*[:=]',block[i])]
 if len(existing)>1:raise SystemExit('Duplicate encryption key in Web environment')
 value=entry+('- POLARION_SETTINGS_KEY=${POLARION_SETTINGS_KEY}' if is_list else 'POLARION_SETTINGS_KEY: "${POLARION_SETTINGS_KEY}"')
 if existing:block[existing[0]]=value
 else:block.insert(stop,value)
else:block.extend([child+'environment:',' '*(width+2)+'POLARION_SETTINGS_KEY: "${POLARION_SETTINGS_KEY}"'])
# Preserve existing data sources. Older upgrades mounted the cache outside LSKY_CACHE_ROOT.
def mounted(target):
 return any(re.search(r'(^|[:\s])'+re.escape(target)+r'/?(?=[:\s"\x27]|$)',s.split('#',1)[0]) for s in block)
if not mounted('/app/upload-cache'):
 for i,line in enumerate(block):
  block[i]=re.sub(r'(?<=:)/monitor/upload-cache/?(?=[:\s"\x27]|$)','/app/upload-cache',line)
required=[('upload_cache','/app/upload-cache'),('svn_keys','/app/var/svn-keys')]
missing=[(name,target) for name,target in required if not mounted(target)]
if missing:
 vol=next((i for i,s in enumerate(block) if re.match('^'+child+r'volumes\s*:',s)),None)
 if vol is None:
  vol=len(block)
  block.append(child+'volumes:')
 if not re.fullmatch(child+r'volumes:\s*(?:#.*)?',block[vol]):raise SystemExit('Inline Web volumes require the manual procedure')
 first=next((s for s in block[vol+1:] if s.strip() and not s.lstrip().startswith('#')), '')
 offset=len(first)-len(first.lstrip()) if first.lstrip().startswith('- ') else width+2
 block[vol+1:vol+1]=[' '*offset+'- '+name+':'+target for name,target in missing]
lines[start:end]=block
if missing:
 top=next((i for i,s in enumerate(lines) if re.match(r'^volumes\s*:',s)),None)
 if top is None:
  top=len(lines)
  lines.append('volumes:')
 if not re.fullmatch(r'volumes:\s*(?:#.*)?',lines[top]):raise SystemExit('Inline volumes require the manual procedure')
 stop=next((i for i in range(top+1,len(lines)) if lines[i].strip() and not lines[i].startswith((' ','#'))),len(lines))
 entries=[s for s in lines[top+1:stop] if s.strip() and not s.lstrip().startswith('#')]
 offset=min((len(s)-len(s.lstrip()) for s in entries),default=2)
 for name,_ in missing:
  if not any(re.match('^'+' '*offset+name+r'\s*:',s) for s in entries):
   lines.insert(top+1,' '*offset+name+':')
(backup/'compose.new').write_text('\n'.join(lines)+'\n')
(backup/'env.new').write_text('\n'.join(envlines)+'\n')
(backup/'expected-key').write_text(key)
PY
chmod --reference="$FILE" "$BACKUP/compose.new"
chmod --reference=.env "$BACKUP/env.new"
STAGE='validating the candidate Compose configuration'
"${COMPOSE[@]}" -p "$PROJECT" --project-directory "$DEPLOY_DIR" --env-file "$BACKUP/env.new" -f "$BACKUP/compose.new" config --quiet
STAGE='creating the PostgreSQL backup'
printf 'Creating PostgreSQL backup...\n'
docker exec "$DB_ID" sh -c 'exec pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$BACKUP/database.dump.partial"
[[ -s $BACKUP/database.dump.partial ]] || die 'Database backup is empty; upgrade stopped before replacing Web'
mv "$BACKUP/database.dump.partial" "$BACKUP/database.dump"
STAGE='validating the PostgreSQL backup'
printf 'Validating PostgreSQL backup...\n'
# Avoid Compose exec and attached stdin on older Docker engines. Validate the
# actual host backup through a private, temporary file in the ORIGINAL database.
VERIFY_FILE=$(docker exec "$DB_ID" mktemp /tmp/cluster-monitor-verify-071.XXXXXX)
[[ $VERIFY_FILE =~ ^/tmp/cluster-monitor-verify-071\.[a-zA-Z0-9]+$ ]] || die 'Unexpected backup verification path'
docker cp "$BACKUP/database.dump" "$DB_ID:$VERIFY_FILE"
docker exec "$DB_ID" pg_restore -l "$VERIFY_FILE" > /dev/null
docker exec "$DB_ID" rm -f -- "$VERIFY_FILE"
VERIFY_FILE=''
printf 'PostgreSQL backup verified.\n'
STAGE='recording the original accounts and settings'
sql "SELECT md5(coalesce(string_agg(id::text||username||password_hash,',' ORDER BY id),'')) FROM admins" > "$BACKUP/admins-before.txt"
SNAPSHOT="SELECT 'admins='||count(*) FROM admins UNION ALL SELECT 'tickets='||count(*) FROM tickets UNION ALL SELECT 'import_batches='||count(*) FROM import_batches;"
for table in opinion_jobs expert_jobs opinion_keys; do
 if [[ $(sql "SELECT to_regclass('public.$table') IS NOT NULL") == t ]]; then SNAPSHOT+="SELECT '$table='||count(*) FROM $table;"; fi
done
printf '%s\n' "$SNAPSHOT" > "$BACKUP/counts-query.sql"
sql "$SNAPSHOT" > "$BACKUP/counts-before.txt"
SETTINGS_QUERY=''
if [[ $(sql "SELECT to_regclass('public.polarion_connection_settings') IS NOT NULL") == t ]]; then
 FIELDS=url,item_id_field,pat_encrypted,version,target_version
 if [[ $(sql "SELECT count(*) FROM information_schema.columns WHERE table_name='polarion_connection_settings' AND column_name IN ('svn_url','svn_username','svn_password_encrypted')") == 3 ]]; then FIELDS+=,svn_url,svn_username,svn_password_encrypted; fi
 SETTINGS_QUERY+="SELECT md5(row($FIELDS)::text) FROM polarion_connection_settings WHERE id=1;"
fi
if [[ $(sql "SELECT to_regclass('public.opinion_settings') IS NOT NULL") == t ]]; then SETTINGS_QUERY+="SELECT md5(value::text) FROM opinion_settings WHERE id=1;"; fi
if [[ -n $SETTINGS_QUERY ]]; then sql "$SETTINGS_QUERY" > "$BACKUP/settings-before.txt"; fi
OLD_IMAGE=$(docker inspect --format '{{.Image}}' "$WEB_ID")
ROLLBACK_IMAGE="cluster-monitor:rollback-071-$STAMP-$$"
docker tag "$OLD_IMAGE" "$ROLLBACK_IMAGE"
python3 - "$FILE" "$BACKUP" "$WEB_SERVICE" "$ROLLBACK_IMAGE" "$DEPLOY_DIR" "$PROJECT" "$DB_SERVICE" "$DB_ID" <<'PY'
import re,shlex,sys
from pathlib import Path
file,backup,service,image,directory,project,db,dbid=sys.argv[1:];backup=Path(backup)
lines=Path(file).read_text(encoding='utf-8-sig').splitlines();active=False;width=0;start=None;end=len(lines)
for i,s in enumerate(lines):
 m=re.fullmatch(r'( +)'+re.escape(service)+r':\s*(?:#.*)?',s)
 if m:start=i;active=True;width=len(m[1]);continue
 if active and s.strip() and not s.lstrip().startswith('#') and len(s)-len(s.lstrip())<=width:end=i;break
if start is None:raise SystemExit('Rollback Web service was not found')
children=[len(s)-len(s.lstrip()) for s in lines[start+1:end] if s.strip() and not s.lstrip().startswith('#')]
child=min(children) if children else width+2
images=[i for i in range(start+1,end) if re.match(r'^ {'+str(child)+r'}image\s*:',lines[i])]
if images:lines[images[0]]=' '*child+'image: '+image
else:lines.insert(start+1,' '*child+'image: '+image)
(backup/'compose.rollback.yaml').write_text('\n'.join(lines)+'\n')
variables={'DEPLOY_DIR':directory,'FILE':file,'PROJECT':project,'WEB_SERVICE':service,'DB_SERVICE':db,'DB_ID':dbid,'BACKUP':str(backup),'ROLLBACK_IMAGE':image}
script='#!/usr/bin/env bash\nset -Eeuo pipefail\numask 077\n'+''.join(k+'='+shlex.quote(v)+'\n' for k,v in variables.items())+'''
if docker compose version >/dev/null 2>&1; then COMPOSE=(docker compose); UP_OPTIONS=(--no-deps --pull never); else COMPOSE=(docker-compose); UP_OPTIONS=(--no-deps); fi
docker image inspect "$ROLLBACK_IMAGE" > /dev/null
cp -p "$BACKUP/compose.rollback.yaml" "$FILE"
"${COMPOSE[@]}" -p "$PROJECT" --project-directory "$DEPLOY_DIR" --env-file "$DEPLOY_DIR/.env" -f "$FILE" up -d --no-build "${UP_OPTIONS[@]}" "$WEB_SERVICE"
[[ $("${COMPOSE[@]}" -p "$PROJECT" --project-directory "$DEPLOY_DIR" --env-file "$DEPLOY_DIR/.env" -f "$FILE" ps -q "$DB_SERVICE") == "$DB_ID" ]]
ready=0
for attempt in $(seq 1 30); do
 web=$("${COMPOSE[@]}" -p "$PROJECT" --project-directory "$DEPLOY_DIR" --env-file "$DEPLOY_DIR/.env" -f "$FILE" ps -q "$WEB_SERVICE")
 if [[ -n $web ]] && docker exec "$web" node -e 'fetch("http://127.0.0.1:3000/",{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then ready=1;break;fi
 sleep 2
done
[[ $ready == 1 ]]
printf 'Previous Web image restored. Database and encryption key retained. Project: %s\\n' "$PROJECT"
'''
(backup/'rollback.sh').write_text(script)
PY
STAGE='loading the Web image'
printf 'Loading Web image %s...\n' "$IMAGE"
if ! docker load -i "$ARCHIVE" 2>"$BACKUP/load.stderr"; then
 cat "$BACKUP/load.stderr" >&2
 grep -Eiq 'connection reset by peer|broken pipe|unexpected EOF' "$BACKUP/load.stderr" || die 'Image load failed before Web replacement'
 printf 'Docker connection interrupted. Checking daemon and retrying with decompressed input once.\n' >&2
 sleep 3
 docker info >/dev/null || die 'Docker daemon unavailable. Check Docker logs before retrying'
 gzip -dc "$ARCHIVE" | docker load || die 'Image retry failed. Check Docker logs and free space. Original Web retained'
fi
[[ $(docker image inspect "$IMAGE" --format '{{.Os}}/{{.Architecture}}') == linux/amd64 ]] || die 'The archive does not contain a linux/amd64 image'
[[ $(docker image inspect "$IMAGE" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') == "$RELEASE_COMMIT" ]] || die 'Loaded image revision does not match the release'
STAGE='testing the Node runtime before replacing Web'
docker run --rm --network none --entrypoint node "$IMAGE" -e 'const {Worker}=require("node:worker_threads");new Worker("0",{eval:true});console.log("Node runtime OK",process.version)' || die 'Node runtime check failed. Original Web retained.'
STAGE='checking Python dependencies before replacing Web'
docker run --rm --network none --entrypoint sh "$IMAGE" -ec '"$PYTHON_BIN" -c "import sqlite3,python.converters.procedure.lsky"' || die 'Python dependency import failed'
STAGE='testing image cache write before replacing Web'
CACHE_PROBE='import tempfile,sys
with tempfile.NamedTemporaryFile(dir=sys.argv[1]) as f:
    f.write(b"ok")
    f.flush()
    f.seek(0)
    if f.read()!=b"ok": raise IOError("cache readback failed")
print("Cache write/read/delete OK",sys.argv[1])'
docker run --rm --network none --entrypoint sh "$IMAGE" -ec '"$PYTHON_BIN" -c "$1" "${LSKY_CACHE_ROOT:?missing cache directory}"' sh "$CACHE_PROBE" || die 'Image cache write/read/delete failed'
STAGE='replacing the Web container'
REPLACED=1
ACTIVATED=1
cp -p "$BACKUP/env.new" "$DEPLOY_DIR/.env.upgrade.$$"
mv -f "$DEPLOY_DIR/.env.upgrade.$$" .env
cp -p "$BACKUP/compose.new" "$FILE.upgrade.$$"
mv -f "$FILE.upgrade.$$" "$FILE"
compose up -d --no-build "${UP_OPTIONS[@]}" "$WEB_SERVICE"
STAGE='checking the new Web container'
READY=0
deadline=$((SECONDS+HEALTH_TIMEOUT))
while (( SECONDS < deadline )); do
 NEW_WEB=$(compose ps -q "$WEB_SERVICE" 2>>"$BACKUP/compose-check.log")
 if [[ -n $NEW_WEB ]] && docker exec "$NEW_WEB" node -e 'fetch("http://127.0.0.1:3000/api/polarion-experts/session",{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then READY=1;break;fi
 sleep 2
done
if [[ $READY != 1 ]]; then
 failed_web=$(compose ps -aq "$WEB_SERVICE" 2>/dev/null || true)
 if [[ -n $failed_web ]]; then docker logs --tail 120 "$failed_web" > "$BACKUP/web-failed.log" 2>&1 || true; fi
fi
[[ $READY == 1 ]] || die 'New Web did not become ready; automatic Web rollback follows'
STAGE='checking conversion settings and cache'
docker exec "$NEW_WEB" sh -ec '"$PYTHON_BIN" -c "$1" "${LSKY_CACHE_ROOT:?missing cache directory}"' sh "$CACHE_PROBE" || die 'Mounted cache write/read/delete failed'
docker exec "$NEW_WEB" node -e 'fetch("http://127.0.0.1:3000/api/converters/settings",{signal:AbortSignal.timeout(10000)}).then(async r=>{if(!r.ok||!(await r.json()).maxBytes)process.exit(1)}).catch(()=>process.exit(1))'
docker exec "$NEW_WEB" sh -ec '"$PYTHON_BIN" -c "$1" /app/var/svn-keys' sh "$CACHE_PROBE" || die 'Mounted SVN key directory write/read/delete failed'
STAGE='checking opinion data migration'
[[ $(sql "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='opinion_items' AND column_name IN ('pending_id','retry')") == 2 ]] || die 'Missing opinion verification fields'
[[ $(sql "SELECT speed FROM opinion_settings WHERE id=1") =~ ^(slow|medium|fast)$ ]] || die 'Missing opinion speed setting'
[[ $(sql "SELECT count(*) FROM opinion_jobs j WHERE j.pending_backup IS NOT NULL AND NOT EXISTS (SELECT 1 FROM opinion_items i WHERE i.job=j.id AND i.pending_id=j.pending_backup)") == 0 ]] || die 'Pending opinion write migration was incomplete'
[[ $(compose ps -q "$DB_SERVICE") == "$DB_ID" ]] || die 'The original PostgreSQL container changed unexpectedly'
sql "SELECT md5(coalesce(string_agg(id::text||username||password_hash,',' ORDER BY id),'')) FROM admins" > "$BACKUP/admins-after.txt"
cmp -s "$BACKUP/admins-before.txt" "$BACKUP/admins-after.txt" || die 'Administrator records changed; inspect the backup'
sql "$SNAPSHOT" > "$BACKUP/counts-after.txt"
if [[ -n $SETTINGS_QUERY ]]; then sql "$SETTINGS_QUERY" > "$BACKUP/settings-after.txt";cmp -s "$BACKUP/settings-before.txt" "$BACKUP/settings-after.txt" || die 'Existing Polarion/SVN connection or opinion settings changed';fi
docker inspect "$NEW_WEB" > "$BACKUP/web-after.json"
docker inspect "$DB_ID" > "$BACKUP/db-after.json"
python3 - "$BACKUP" <<'PY'
import json,sys
from pathlib import Path
b=Path(sys.argv[1]);old=json.loads((b/'web-before.json').read_text())[0];new=json.loads((b/'web-after.json').read_text())[0]
if old['HostConfig'].get('PortBindings')!=new['HostConfig'].get('PortBindings'):raise SystemExit('Original Web port bindings changed')
def settings(container):
 return dict(entry.split('=',1) for entry in container['Config']['Env'] if '=' in entry)
previous,current=settings(old),settings(new)
for key in ('LSKY_BASE_URL','LSKY_API_TOKEN','LSKY_UPLOAD_TIMEOUT_MS'):
 if previous.get(key) and previous[key]!=current.get(key):
  raise SystemExit('Existing image service setting changed: '+key)
before=json.loads((b/'db-before.json').read_text())[0];after=json.loads((b/'db-after.json').read_text())[0]
if before['Id']!=after['Id'] or before.get('Mounts')!=after.get('Mounts'):raise SystemExit('Original PostgreSQL container or volume changed')
env=next((s.split('=',1)[1] for s in new['Config']['Env'] if s.startswith('POLARION_SETTINGS_KEY=')),'')
if env.lower()!=(b/'expected-key').read_text().lower():raise SystemExit('Configuration encryption key was not preserved')
PY
if ! cmp -s "$BACKUP/counts-before.txt" "$BACKUP/counts-after.txt"; then printf 'NOTICE: Record counts changed; check concurrent activity and backup counts.\n';fi
ACTIVATED=0
printf '\nUpgrade complete: %s\nCompose project: %s\nBackup: %s\n' "$IMAGE" "$PROJECT" "$BACKUP"
printf 'Original database container, volume, ports, accounts and connection settings were retained.\n'
compose ps "$WEB_SERVICE" "$DB_SERVICE"
