import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { vi } from 'vitest';
import { SuggestionsController } from './suggestions.controller.js';
import { SuggestionsService } from './suggestions.service.js';

describe('API de sugerencias', () => {
  let app: INestApplication;
  const analyze = vi.fn().mockResolvedValue({ items: [] });
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [SuggestionsController],
      providers: [{ provide: SuggestionsService, useValue: { analyze } }],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(async () => app?.close());
  beforeEach(() => analyze.mockClear());

  it('transforma y valida parámetros GET y pasa la sesión', async () => {
    await request(app.getHttpServer())
      .get('/sugerencias?coverageDays=14&leadDays=3&safetyPercent=10')
      .set('Cookie', 'md_session=prueba')
      .expect(200);
    expect(analyze).toHaveBeenCalledWith(
      'prueba',
      expect.objectContaining({
        coverageDays: 14,
        leadDays: 3,
        safetyPercent: 10,
      }),
      false,
    );
  });
  it('POST utiliza los valores predeterminados', async () => {
    await request(app.getHttpServer())
      .post('/sugerencias/analizar')
      .send({})
      .expect(201);
    expect(analyze).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({
        coverageDays: 7,
        leadDays: 2,
        safetyPercent: 20,
      }),
      true,
    );
  });
  it('rechaza negativos, fracciones, booleanos, exceso de rango y campos desconocidos', async () => {
    for (const data of [
      { coverageDays: 0 },
      { leadDays: -1 },
      { safetyPercent: 101 },
      { coverageDays: 2.5 },
      { coverageDays: true },
      { force: true },
    ]) {
      await request(app.getHttpServer())
        .post('/sugerencias/analizar')
        .send(data)
        .expect(400);
    }
    expect(analyze).not.toHaveBeenCalled();
  });
});
