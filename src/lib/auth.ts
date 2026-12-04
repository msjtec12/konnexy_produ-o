import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import type { UserRole } from "@/generated/prisma/client";
import { getDb } from "./db";
import { sha256, verifySecret } from "./crypto";

export const SESSION_COOKIE_NAME = "konnexy_session";
export const TERMINAL_COOKIE_NAME = "konnexy_terminal";

export interface SessionPayload {
  userId: string;
  tenantId: string | null;
  role: UserRole;
  name: string;
  email: string;
  sectorId: string | null;
  terminalId?: string | null;
  autoLogoutAt?: number | null;
}

export interface TerminalPayload {
  terminalId: string;
  tenantId: string;
  sectorId: string | null;
  name: string;
  code: string;
  autoLogoutMinutes: number;
}

function getSecretKey(): Uint8Array {
  const raw =
    process.env.AUTH_SECRET ||
    "konnexy-dev-secret-change-in-production-32chars-minimum";
  return new TextEncoder().encode(raw);
}

export async function signSessionToken(
  payload: SessionPayload,
  expiresInSeconds = 60 * 60 * 12
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (!payload.userId || !payload.role) return null;

    if (
      typeof payload.autoLogoutAt === "number" &&
      Date.now() > payload.autoLogoutAt
    ) {
      return null;
    }

    return {
      userId: String(payload.userId),
      tenantId: payload.tenantId ? String(payload.tenantId) : null,
      role: payload.role as UserRole,
      name: String(payload.name ?? ""),
      email: String(payload.email ?? ""),
      sectorId: payload.sectorId ? String(payload.sectorId) : null,
      terminalId: payload.terminalId ? String(payload.terminalId) : null,
      autoLogoutAt:
        typeof payload.autoLogoutAt === "number" ? payload.autoLogoutAt : null,
    };
  } catch {
    return null;
  }
}

export async function signTerminalToken(
  payload: TerminalPayload
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(getSecretKey());
}

export async function verifyTerminalCookieToken(
  token: string
): Promise<TerminalPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (!payload.terminalId || !payload.tenantId) return null;
    return {
      terminalId: String(payload.terminalId),
      tenantId: String(payload.tenantId),
      sectorId: payload.sectorId ? String(payload.sectorId) : null,
      name: String(payload.name ?? ""),
      code: String(payload.code ?? ""),
      autoLogoutMinutes: Number(payload.autoLogoutMinutes ?? 15),
    };
  } catch {
    return null;
  }
}

export async function getSessionFromCookies(): Promise<SessionPayload | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export async function getTerminalFromCookies(): Promise<TerminalPayload | null> {
  const store = await cookies();
  const token = store.get(TERMINAL_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifyTerminalCookieToken(token);
}

export async function setSessionCookie(
  payload: SessionPayload,
  maxAgeSeconds = 60 * 60 * 12
): Promise<void> {
  const jwt = await signSessionToken(payload, maxAgeSeconds);
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, jwt, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}

export async function setTerminalCookie(
  payload: TerminalPayload
): Promise<void> {
  const jwt = await signTerminalToken(payload);
  const store = await cookies();
  store.set(TERMINAL_COOKIE_NAME, jwt, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function authenticateWithEmailPassword(
  email: string,
  password: string
): Promise<SessionPayload | null> {
  const db = await getDb();
  const user = await db.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  if (!user || !user.active) return null;

  const valid = await verifySecret(password, user.passwordHash);
  if (!valid) return null;

  if (user.tenantId) {
    const tenant = await db.tenant.findUnique({ where: { id: user.tenantId } });
    if (!tenant || !tenant.active) return null;
  }

  return {
    userId: user.id,
    tenantId: user.tenantId,
    role: user.role,
    name: user.name,
    email: user.email,
    sectorId: user.sectorId,
    terminalId: null,
    autoLogoutAt: null,
  };
}

export async function authorizeTerminalByCode(
  code: string,
  rawToken: string
): Promise<TerminalPayload | null> {
  const db = await getDb();
  const terminal = await db.authorizedTerminal.findUnique({
    where: { code: code.trim().toUpperCase() },
  });
  if (!terminal || !terminal.active) return null;
  if (terminal.tokenHash !== sha256(rawToken.trim())) return null;

  await db.authorizedTerminal.update({
    where: { id: terminal.id },
    data: { lastSeenAt: new Date() },
  });

  return {
    terminalId: terminal.id,
    tenantId: terminal.tenantId,
    sectorId: terminal.sectorId,
    name: terminal.name,
    code: terminal.code,
    autoLogoutMinutes: terminal.autoLogoutMinutes,
  };
}

export async function authenticateOperatorByPin(
  terminal: TerminalPayload,
  pin: string,
  operatorEmail?: string
): Promise<SessionPayload | null> {
  const db = await getDb();
  const candidates = await db.user.findMany({
    where: {
      tenantId: terminal.tenantId,
      active: true,
      pinHash: { not: null },
      role: { in: ["OPERATOR", "SUPERVISOR", "ADMIN"] },
      ...(operatorEmail ? { email: operatorEmail.trim().toLowerCase() } : {}),
    },
  });

  for (const user of candidates) {
    if (user.pinHash && (await verifySecret(pin.trim(), user.pinHash))) {
      const autoLogoutMs = Math.max(1, terminal.autoLogoutMinutes) * 60 * 1000;
      return {
        userId: user.id,
        tenantId: user.tenantId,
        role: user.role,
        name: user.name,
        email: user.email,
        sectorId: user.sectorId ?? terminal.sectorId,
        terminalId: terminal.terminalId,
        autoLogoutAt: Date.now() + autoLogoutMs,
      };
    }
  }

  return null;
}

export function assertRole(
  session: SessionPayload | null,
  allowedRoles: UserRole[]
): SessionPayload {
  if (!session) {
    throw new AuthError("Não autenticado.", 401);
  }
  if (!allowedRoles.includes(session.role)) {
    throw new AuthError("Sem permissão para esta operação.", 403);
  }
  return session;
}

export function assertTenantSession(
  session: SessionPayload | null,
  allowedRoles: UserRole[]
): SessionPayload & { tenantId: string } {
  const valid = assertRole(session, allowedRoles);
  if (!valid.tenantId) {
    throw new AuthError("Sessão sem empresa associada.", 403);
  }
  return valid as SessionPayload & { tenantId: string };
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}
