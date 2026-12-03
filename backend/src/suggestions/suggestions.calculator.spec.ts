import {
  calculate,
  type StockProduct,
  type SalesStats,
} from './suggestions.calculator.js';

const now = new Date('2026-12-03T12:00:00Z');
const first = new Date(now.getTime() - 90 * 86400000);
const product: StockProduct = {
  id: 1,
  code: 'AGUA',
  name: 'Agua',
  stock: 20,
  minStock: 5,
  cost: 10,
  unitType: 'unidad',
  createdAt: first,
};
const stats: SalesStats = {
  productId: 1,
  total: 1000,
  recent: 140,
  previous: 280,
  last90: 900,
  stockout: false,
};
const settings = { coverageDays: 7, leadDays: 2, safetyPercent: 20 };

describe('Reposición basada en ventas', () => {
  it('calcula cobertura, plazo, reserva y costo; detecta demanda en descenso', () => {
    expect(calculate(product, stats, first, now, settings)).toMatchObject({
      avgDailySales: 10,
      suggestedQuantity: 88,
      estimatedCost: 880,
      trend: 'bajando',
      action: 'comprar',
      daysOfStock: 2,
      priority: 'alta',
    });
  });
  it('no recomienda comprar de nuevo cuando el stock ya cubre la demanda', () => {
    expect(
      calculate({ ...product, stock: 500 }, stats, first, now, settings),
    ).toMatchObject({ suggestedQuantity: 0, action: 'reducir' });
  });
  it('sin ventas utiliza únicamente el mínimo y muestra confianza baja', () => {
    expect(
      calculate({ ...product, stock: 2 }, undefined, null, now, settings),
    ).toMatchObject({
      suggestedQuantity: 3,
      confidence: 'baja',
      avgDailySales: 0,
      daysOfStock: null,
    });
  });
  it('no pide comprar un producto sin demanda ni mínimo', () => {
    expect(
      calculate(
        { ...product, stock: 0, minStock: 0 },
        undefined,
        null,
        now,
        settings,
      ).suggestedQuantity,
    ).toBe(0);
  });
  it('permite libras con centésimas y redondea unidades hacia arriba', () => {
    const partial = { ...stats, recent: 1, last90: 1 };
    const byWeight = calculate(
      { ...product, stock: 0, minStock: 0, unitType: 'libra' },
      partial,
      first,
      now,
      settings,
    );
    const byUnit = calculate(
      { ...product, stock: 0, minStock: 0 },
      partial,
      first,
      now,
      settings,
    );
    expect(byWeight.suggestedQuantity).toBe(0.58);
    expect(byUnit.suggestedQuantity).toBe(1);
  });
  it('incluye el déficit de stock negativo y advierte sobre agotamientos', () => {
    expect(
      calculate(
        { ...product, stock: -5 },
        { ...stats, stockout: true },
        first,
        now,
        settings,
      ),
    ).toMatchObject({
      suggestedQuantity: 113,
      confidence: 'baja',
      priority: 'alta',
    });
  });
  it('no diluye los promedios de productos nuevos entre 14 días inexistentes', () => {
    const createdAt = new Date(now.getTime() - 2 * 86400000);
    expect(
      calculate(
        { ...product, createdAt },
        { ...stats, recent: 4, last90: 4 },
        first,
        now,
        settings,
      ),
    ).toMatchObject({
      avgDailySales: 2,
      confidence: 'baja',
      trend: 'sin_base',
    });
  });
});
