import { vi } from 'vitest';
import { SuggestionsService } from './suggestions.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AuthService } from '../auth/auth.service.js';
import type { GeminiService } from './gemini.service.js';

function setup() {
  const now = new Date();
  const product = {
    id: 1,
    code: 'AGUA',
    name: 'Agua',
    stock: 0,
    minStock: 2,
    cost: 5,
    isActive: true,
    parentProductId: null,
    unitType: 'unidad',
    createdAt: new Date(now.getTime() - 90 * 86400000),
  };
  const records = {
    findFirst: vi.fn().mockResolvedValue(null),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn().mockResolvedValue({ id: 10 }),
    update: vi.fn().mockResolvedValue({}),
  };
  const tx = {
    product: { findMany: vi.fn().mockResolvedValue([product]) },
    sale: {
      aggregate: vi
        .fn()
        .mockResolvedValue({ _min: { createdAt: product.createdAt } }),
    },
    $queryRaw: vi
      .fn()
      .mockResolvedValue([
        {
          productId: 1,
          total: 10,
          recent: 10,
          previous: 0,
          last90: 10,
          stockout: false,
        },
      ]),
    suggestionAnalysis: records,
  };
  const prisma = {
    ...tx,
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const auth = { currentUser: vi.fn().mockResolvedValue({ id: 1 }) };
  const gemini = {
    configured: true,
    model: 'test-model',
    explain: vi
      .fn()
      .mockResolvedValue({
        summary: 'Reponer agua',
        insights: [{ productId: 1, reason: 'Hay demanda' }],
      }),
  };
  const service = new SuggestionsService(
    prisma as unknown as PrismaService,
    auth as unknown as AuthService,
    gemini as unknown as GeminiService,
  );
  return { service, records, auth, gemini, prisma };
}
const settings = { coverageDays: 7, leadDays: 2, safetyPercent: 20 };
afterEach(() => vi.unstubAllEnvs());

describe('Consultas y control de consumo de IA', () => {
  it('rechaza sesiones antes de leer ventas o llamar a Gemini', async () => {
    const { service, auth, prisma, gemini } = setup();
    auth.currentUser.mockRejectedValue(new Error('Sin sesión'));
    await expect(service.analyze(undefined, settings, true)).rejects.toThrow(
      'Sin sesión',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(gemini.explain).not.toHaveBeenCalled();
  });
  it('GET calcula sin consumir IA y sin reservar cuota', async () => {
    const { service, gemini, records } = setup();
    const result = await service.analyze('token', settings, false);
    expect(result.items[0].suggestedQuantity).toBeGreaterThan(0);
    expect(gemini.explain).not.toHaveBeenCalled();
    expect(records.create).not.toHaveBeenCalled();
  });
  it('reutiliza un análisis guardado incluso en POST', async () => {
    const { service, gemini, records } = setup();
    records.findFirst.mockResolvedValue({
      createdAt: new Date(),
      payload: { summary: 'Guardado', insights: [] },
    });
    expect((await service.analyze('token', settings, true)).ai.status).toBe(
      'cached',
    );
    expect(gemini.explain).not.toHaveBeenCalled();
  });
  it('conserva los cálculos cuando no hay clave o el proveedor falla', async () => {
    const { service, gemini, records } = setup();
    gemini.configured = false;
    expect((await service.analyze('token', settings, true)).ai.configured).toBe(
      false,
    );
    expect(gemini.explain).not.toHaveBeenCalled();
    gemini.configured = true;
    gemini.explain.mockRejectedValue(new Error('HTTP 429'));
    const result = await service.analyze('token', settings, true);
    expect(result.ai.status).toBe('unavailable');
    expect(result.items).toHaveLength(1);
    expect(records.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: { status: 'failed' },
    });
  });
  it('el límite diario y la pausa impiden llamadas adicionales', async () => {
    vi.stubEnv('GEMINI_DAILY_REQUEST_LIMIT', '2');
    const { service, gemini, records } = setup();
    records.count.mockResolvedValue(2);
    expect((await service.analyze('token', settings, true)).ai.status).toBe(
      'limited',
    );
    expect(gemini.explain).not.toHaveBeenCalled();
    records.count.mockResolvedValue(0);
    records.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 99 });
    expect((await service.analyze('token', settings, true)).ai.status).toBe(
      'limited',
    );
    expect(gemini.explain).not.toHaveBeenCalled();
  });
  it('guarda una explicación válida sin permitir que cambie las cantidades', async () => {
    const { service, gemini, records } = setup();
    const result = await service.analyze('token', settings, true);
    expect(result.ai.status).toBe('generated');
    expect(gemini.explain).toHaveBeenCalledTimes(1);
    expect(result.items[0].suggestedQuantity).toBeGreaterThan(0);
    expect(records.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'complete' }),
      }),
    );
  });
});
