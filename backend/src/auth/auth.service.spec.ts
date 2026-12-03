import { hash } from 'bcryptjs';
import { createHash } from 'node:crypto';
import { AuthService, SESSION_TTL_MS } from './auth.service.js';

describe('AuthService', () => {
  const user = { id: 7, username: 'demo.user', isActive: true, passwordHash: '' };
  const token = 'opaque-token';
  const tokenHash = createHash('sha256').update(token).digest('hex');
  let prisma: any;
  let service: AuthService;

  beforeEach(async () => {
    user.passwordHash = await hash('secret-pass', 4);
    prisma = {
      user: { findUnique: vi.fn(async () => user) },
      authSession: {
        upsert: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(),
      },
      $transaction: vi.fn(async (write) => write(prisma)),
      $queryRaw: vi.fn(),
    };
    service = new AuthService(prisma);
  });

  it('creates a random session while only persisting a token hash', async () => {
    const result = await service.login('demo.user', 'secret-pass');
    expect(result.user).toEqual({ id: 7, username: 'demo.user' });
    expect(result.token).toHaveLength(43);
    expect(prisma.authSession.upsert.mock.calls[0][0].create.tokenHash).not.toBe(result.token);
    expect(prisma.authSession.upsert.mock.calls[0][0].create.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('uses the same unauthorized error for absent users and bad passwords', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);
    await expect(service.login('missing', 'anything')).rejects.toMatchObject({ status: 401 });
    await expect(service.login('demo.user', 'incorrect')).rejects.toMatchObject({ status: 401 });
  });

  it('rejects inactive users and malformed fields', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({ ...user, isActive: false });
    await expect(service.login('demo.user', 'secret-pass')).rejects.toMatchObject({ status: 401 });
    await expect(service.login('', 'secret-pass')).rejects.toMatchObject({ status: 400 });
    await expect(service.login('demo.user', '')).rejects.toMatchObject({ status: 400 });
  });

  it('slides a valid session and rejects expired, revoked, and inactive sessions', async () => {
    const session = { id: 's1', userId: 7, tokenHash, expiresAt: new Date(Date.now() + SESSION_TTL_MS), lastActivity: new Date(), user: { id: 7, username: 'demo.user', isActive: true } };
    prisma.authSession.findFirst.mockResolvedValue(session);
    prisma.authSession.findUnique.mockResolvedValue(session);
    expect(await service.currentUser(token)).toMatchObject({ id: 7, isActive: true });
    expect(prisma.authSession.update).toHaveBeenCalled();

    prisma.authSession.findUnique.mockResolvedValueOnce({ ...session, tokenHash: null });
    await expect(service.currentUser(token)).rejects.toMatchObject({ status: 401 });

    prisma.authSession.findUnique.mockResolvedValueOnce({ ...session, expiresAt: new Date(Date.now() - 1) });
    await expect(service.currentUser(token)).rejects.toMatchObject({ status: 401 });
    prisma.authSession.findUnique.mockResolvedValueOnce({ ...session, lastActivity: new Date(Date.now() - SESSION_TTL_MS - 1) });
    await expect(service.currentUser(token)).rejects.toMatchObject({ status: 401 });
    prisma.authSession.findFirst.mockResolvedValueOnce(null);
    await expect(service.currentUser(token)).rejects.toMatchObject({ status: 401 });
    prisma.authSession.findUnique.mockResolvedValueOnce({ ...session, user: { ...session.user, isActive: false } });
    await expect(service.currentUser(token)).rejects.toMatchObject({ status: 401 });
  });

  it('clears the current hash on logout while retaining the row', async () => {
    const session = { id: 's1', userId: 7, tokenHash };
    prisma.authSession.findFirst.mockResolvedValue(session);
    prisma.authSession.findUnique.mockResolvedValue(session);
    await service.logout(token);
    expect(prisma.authSession.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { tokenHash: null } });
  });

  it('limits repeated failed attempts', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    for (let i = 0; i < 10; i++) await expect(service.login('blocked-user', 'bad')).rejects.toMatchObject({ status: 401 });
    await expect(service.login('blocked-user', 'bad')).rejects.toMatchObject({ status: 429 });
  }, 15000);
});
