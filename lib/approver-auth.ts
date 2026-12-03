import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { PoolClient } from "pg";
import { cookies } from "next/headers";
import { ensureSchema, pool } from "@/lib/db";
import { APPROVER_PASSWORD_MAX_LENGTH } from "@/lib/approval-types";

const derive = promisify(scrypt);
const cookieName = "cluster_approver_session";
const maxAge = 8 * 60 * 60;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export async function hashApproverPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await derive(password, salt, 64) as Buffer).toString("hex")}`;
}

async function recordAttempt(username: string, ip: string) {
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    const ipHash = hash(ip);
    await db.query("SELECT pg_advisory_xact_lock(8042413,hashtext($1)), pg_advisory_xact_lock(8042414,hashtext($2))", [username, ipHash]);
    await db.query("DELETE FROM ticket_approver_login_attempts WHERE created_at <= now()-interval '10 minutes'");
    const { rows: [counts] } = await db.query<{ account_count: number; ip_count: number }>(
      `SELECT (SELECT count(*)::int FROM ticket_approver_login_attempts WHERE username=$1) AS account_count,
              (SELECT count(*)::int FROM ticket_approver_login_attempts WHERE ip_hash=$2) AS ip_count`, [username, ipHash],
    );
    const allowed = counts.account_count < 10 && counts.ip_count < 40;
    if (allowed) await db.query("INSERT INTO ticket_approver_login_attempts(username,ip_hash) VALUES($1,$2)", [username, ipHash]);
    await db.query("COMMIT");
    return allowed;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export async function signInApprover(raw: unknown, ip: string) {
  if (!raw || typeof raw !== "object") return { status: 400 as const, error: "请输入审批账号和密码" };
  const { username, password } = raw as Record<string, unknown>;
  const login = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (!login || login.length > 60 || typeof password !== "string" || !password || password.length > APPROVER_PASSWORD_MAX_LENGTH) {
    return { status: 400 as const, error: "请输入有效的审批账号和密码" };
  }
  await ensureSchema();
  if (!(await recordAttempt(login, ip))) return { status: 429 as const, error: "尝试次数过多，请稍后重试" };
  const { rows: [account] } = await pool().query<{ id: string; password_hash: string }>(
    "SELECT id::text,password_hash FROM ticket_approvers WHERE username=$1 AND enabled", [login],
  );
  const [salt, expected] = (account?.password_hash ?? "").split(":");
  const actual = await derive(password, salt || "ticket-approver-unknown", 64) as Buffer;
  if (!account || !/^[a-f0-9]{128}$/.test(expected) || !timingSafeEqual(actual, Buffer.from(expected, "hex"))) {
    return { status: 401 as const, error: "账号或密码错误" };
  }
  const token = randomBytes(32).toString("base64url");
  const result = await pool().query(`INSERT INTO ticket_approver_sessions(token_hash,approver_id,expires_at)
    SELECT $1,id,now()+interval '8 hours' FROM ticket_approvers WHERE id=$2 AND enabled AND password_hash=$3 FOR SHARE`,
  [hash(token), account.id, account.password_hash]);
  if (!result.rowCount) return { status: 401 as const, error: "账号或密码错误" };
  return { status: 200 as const, token };
}

export const approverCookie = (token: string) => ({
  name: cookieName, value: token, httpOnly: true, sameSite: "lax" as const,
  secure: process.env.COOKIE_SECURE === "true", path: "/", maxAge: token ? maxAge : 0,
});

export async function approverToken() {
  return (await cookies()).get(cookieName)?.value;
}

export async function approverSession(token: string | undefined, db?: PoolClient) {
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  await ensureSchema();
  const { rows: [account] } = await (db ?? pool()).query<{ id: string; name: string }>(
    `SELECT a.id::text,a.name FROM ticket_approver_sessions s JOIN ticket_approvers a ON a.id=s.approver_id
     WHERE s.token_hash=$1 AND s.expires_at>now() AND a.enabled${db ? " FOR SHARE OF a" : ""}`, [hash(token)],
  );
  // A password reset can revoke this token while the account lock is being acquired.
  if (db && account && !(await db.query("SELECT 1 FROM ticket_approver_sessions WHERE token_hash=$1 AND expires_at>now()", [hash(token)])).rowCount) return null;
  return account ?? null;
}

export async function getApprover() {
  return approverSession(await approverToken());
}

export async function signOutApprover(token: string | undefined) {
  if (!token) return;
  await ensureSchema();
  await pool().query("DELETE FROM ticket_approver_sessions WHERE token_hash=$1", [hash(token)]);
}
