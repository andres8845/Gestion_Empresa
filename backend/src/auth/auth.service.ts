import { Injectable, UnauthorizedException, BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { compare } from 'bcryptjs';
import { Prisma } from '../generated/prisma/client.js';
import { setAuditContext } from '../prisma/audit-context.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const SESSION_TTL_MS = 30 * 60 * 1000;
const GENERIC_LOGIN_ERROR = 'Usuario o contraseña incorrectos';
const INVALID_SESSION_ERROR = 'Sesión inválida o expirada';
const DUMMY_HASH = '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6qNgGGpZ5QKJ6A7dN4hT7k2gP5c3W';
const SESSION_USER = { user: { select: { id: true, username: true, isActive: true } } } as const;

type SessionMatch = {
  session: Prisma.AuthSessionGetPayload<{ include: typeof SESSION_USER }>;
  isCurrent: boolean;
  tokenHash: string;
  lastActivity: Date;
  expiresAt: Date;
};

function previousTokenData(tokenHash: string, lastActivity: Date, expiresAt: Date) {
  return { tokenHash, lastActivity: lastActivity.toISOString(), expiresAt: expiresAt.toISOString() };
}

@Injectable()
export class AuthService {
  private readonly attempts = new Map<string, { count: number; until: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async login(username: unknown, password: unknown) {
    if (typeof username !== 'string' || typeof password !== 'string' ||
      !username.trim() || !password || username.length > 100 || password.length > 200) {
      throw new BadRequestException({ success: false, message: 'Usuario y contraseña son obligatorios y deben tener formato válido' });
    }
    const key = username.trim().toLowerCase();
    const now = Date.now();
    const attempt = this.attempts.get(key);
    if (attempt && attempt.until > now && attempt.count >= 10) throw new HttpException({ success: false, message: 'Demasiados intentos. Intente nuevamente más tarde.' }, HttpStatus.TOO_MANY_REQUESTS);

    const user = await this.prisma.user.findUnique({ where: { username: key } });
    const valid = await compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !user.isActive || !valid) {
      const current = this.attempts.get(key);
      this.attempts.set(key, current && current.until > now
        ? { count: current.count + 1, until: current.until }
        : { count: 1, until: now + 15 * 60 * 1000 });
      throw new UnauthorizedException({ success: false, message: GENERIC_LOGIN_ERROR });
    }
    this.attempts.delete(key);
    const token = randomBytes(32).toString('base64url');
    await this.prisma.$transaction(async (tx) => {
      await this.lockSessions(tx, user.id);
      const existing = await tx.authSession.findUnique({ where: { userId: user.id } });
      const lastActivity = new Date();
      const data = {
        tokenHash: this.hashToken(token),
        expiresAt: new Date(lastActivity.getTime() + SESSION_TTL_MS),
        lastActivity,
      };
      await setAuditContext(tx, user.id, 'inicio_sesion');
      await tx.authSession.upsert({
        where: { userId: user.id },
        create: { userId: user.id, ...data },
        update: {
          ...data,
          previousToken: existing?.tokenHash
            ? previousTokenData(existing.tokenHash, existing.lastActivity, existing.expiresAt)
            : undefined,
        },
      });
    }, { isolationLevel: 'ReadCommitted' });
    return { token, user: { id: user.id, username: user.username } };
  }

  async currentUser(token?: string) {
    if (!token || token.length > 200) throw this.invalidSession();
    const user = await this.prisma.$transaction(async (tx) => {
      const match = await this.findSession(token, tx);
      if (!match) return;

      const now = new Date();
      if (!this.isValid(match, now.getTime())) {
        await this.clearToken(tx, match);
        return;
      }
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
      await tx.authSession.update({
        where: { id: match.session.id },
        data: match.isCurrent
          ? { lastActivity: now, expiresAt }
          : { previousToken: previousTokenData(match.tokenHash, now, expiresAt) },
      });
      return match.session.user;
    }, { isolationLevel: 'ReadCommitted' });
    if (!user) throw this.invalidSession();
    return user;
  }

  async validateSession(token?: string) {
    if (!token || token.length > 200) throw this.invalidSession();
    const match = await this.findSession(token);
    if (!match || !this.isValid(match, Date.now())) throw this.invalidSession();
    return match.session.user;
  }

  async logout(token?: string) {
    if (!token || token.length > 200) return;
    await this.prisma.$transaction(async (tx) => {
      const match = await this.findSession(token, tx);
      if (!match) return;
      await setAuditContext(tx, match.session.userId, 'cierre_sesion');
      await this.clearToken(tx, match);
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async findSession(token: string, tx?: Prisma.TransactionClient): Promise<SessionMatch | undefined> {
    const tokenHash = this.hashToken(token);
    const db = tx ?? this.prisma;
    let session = await db.authSession.findFirst({
      where: { OR: [{ tokenHash }, { previousToken: { path: ['tokenHash'], equals: tokenHash } }] },
      include: SESSION_USER,
    });
    if (!session) return;
    if (tx) {
      await this.lockSessions(tx, session.userId);
      // El token pudo cambiar de campo o quedar revocado mientras esperaba el bloqueo.
      session = await tx.authSession.findUnique({ where: { userId: session.userId }, include: SESSION_USER });
      if (!session) return;
    }

    if (session.tokenHash === tokenHash) {
      return { session, isCurrent: true, tokenHash, lastActivity: session.lastActivity, expiresAt: session.expiresAt };
    }
    const previous = session.previousToken;
    if (!previous || typeof previous !== 'object' || Array.isArray(previous) || previous.tokenHash !== tokenHash ||
      typeof previous.lastActivity !== 'string' || typeof previous.expiresAt !== 'string') return;
    return { session, isCurrent: false, tokenHash, lastActivity: new Date(previous.lastActivity), expiresAt: new Date(previous.expiresAt) };
  }

  private async lockSessions(tx: Prisma.TransactionClient, userId: number) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE`;
  }

  private async clearToken(tx: Prisma.TransactionClient, match: SessionMatch) {
    await tx.authSession.update({
      where: { id: match.session.id },
      data: match.isCurrent ? { tokenHash: null } : { previousToken: Prisma.DbNull },
    });
  }

  private isValid(match: SessionMatch, now: number) {
    return match.session.user.isActive && match.expiresAt.getTime() > now &&
      match.lastActivity.getTime() + SESSION_TTL_MS > now;
  }

  private invalidSession() {
    return new UnauthorizedException({ success: false, message: INVALID_SESSION_ERROR });
  }

  private hashToken(token: string) { return createHash('sha256').update(token).digest('hex'); }
}
