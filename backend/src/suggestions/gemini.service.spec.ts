import { afterEach, vi } from 'vitest';
import { GeminiService, validateExplanation } from './gemini.service.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe('Respuesta de Gemini', () => {
  it('rechaza IDs inventados, duplicados y contenido mal formado', () => {
    for (const value of [
      null,
      { summary: '', insights: [] },
      { summary: 'x', insights: [{ productId: 99, reason: 'x' }] },
      {
        summary: 'x',
        insights: [
          { productId: 1, reason: 'a' },
          { productId: 1, reason: 'b' },
        ],
      },
    ]) {
      expect(() => validateExplanation(value, [1, 2])).toThrow();
    }
  });
  it('solo conserva los campos permitidos, nunca cantidades sugeridas por el modelo', () => {
    expect(
      validateExplanation(
        {
          summary: 'Revisar compras',
          insights: [
            {
              productId: 1,
              reason: 'Demanda en aumento',
              suggestedQuantity: 999,
            },
          ],
        },
        [1],
      ),
    ).toEqual({
      summary: 'Revisar compras',
      insights: [{ productId: 1, reason: 'Demanda en aumento' }],
    });
  });
  it('usa la clave en una cabecera, un timeout y salida estructurada sin herramientas externas', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'clave-de-prueba');
    const fetchMock = vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [{ text: '{"summary":"Sin datos","insights":[]}' }],
              },
            },
          ],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      new GeminiService().explain([], {
        coverageDays: 7,
        leadDays: 2,
        safetyPercent: 20,
      }),
    ).resolves.toEqual({ summary: 'Sin datos', insights: [] });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain('clave-de-prueba');
    expect(init.headers['x-goog-api-key']).toBe('clave-de-prueba');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body).generationConfig.responseMimeType).toBe(
      'application/json',
    );
    expect(JSON.parse(init.body).tools).toBeUndefined();
  });
  it('rechaza respuestas truncadas y no reintenta errores del proveedor', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'prueba');
    const mock = vi.fn().mockResolvedValue({ ok: false, status: 429 });
    vi.stubGlobal('fetch', mock);
    await expect(
      new GeminiService().explain([], {
        coverageDays: 7,
        leadDays: 0,
        safetyPercent: 0,
      }),
    ).rejects.toThrow('429');
    expect(mock).toHaveBeenCalledTimes(1);
    mock.mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ finishReason: 'MAX_TOKENS' }] }),
    });
    await expect(
      new GeminiService().explain([], {
        coverageDays: 7,
        leadDays: 0,
        safetyPercent: 0,
      }),
    ).rejects.toThrow('completó');
  });
});
