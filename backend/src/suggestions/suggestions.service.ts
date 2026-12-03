import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  calculate,
  type SalesStats,
  type Settings,
} from './suggestions.calculator.js';
import { GeminiService, validateExplanation } from './gemini.service.js';

const DAY = 86_400_000;
const CACHE_MS = 6 * 60 * 60 * 1000;
export function dailyLimit() {
  const value = Number(process.env.GEMINI_DAILY_REQUEST_LIMIT ?? 10);
  return Number.isInteger(value) && value >= 0 && value <= 50 ? value : 10;
}

@Injectable()
export class SuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly gemini: GeminiService,
  ) {}

  private async snapshot(settings: Settings) {
    const now = new Date();
    const since14 = new Date(now.getTime() - 14 * DAY);
    const since28 = new Date(now.getTime() - 28 * DAY);
    const since90 = new Date(now.getTime() - 90 * DAY);
    // Una sola instantánea consistente de ventas e inventario. Los movimientos
    // conservan la conversión de paquetes que se aplicó al registrar la venta.
    const [products, stats, first] = await this.prisma.$transaction(
      async (tx) => {
        const products = await tx.product.findMany({
          where: { isActive: true, parentProductId: null },
          orderBy: { id: 'asc' },
        });
        const stats = await tx.$queryRaw<SalesStats[]>`
        WITH consumption AS (
          SELECT m.product_id, -m.quantity AS quantity, s.created_at
          FROM stock_movements m JOIN sales s ON s.id = m.sale_id
          WHERE s.status = 'activa' AND m.movement_type = 'venta' AND s.created_at <= ${now}
          UNION ALL
          SELECT COALESCE(p.parent_product_id, p.id), d.quantity * p.units_per_package, s.created_at
          FROM sale_details d JOIN sales s ON s.id = d.sale_id JOIN products p ON p.id = d.product_id
          WHERE s.status = 'activa' AND s.created_at <= ${now}
            AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.sale_id = s.id AND m.movement_type = 'venta')
        )
        SELECT product_id AS "productId", SUM(quantity)::float8 AS total,
          COALESCE(SUM(quantity) FILTER (WHERE created_at > ${since14}), 0)::float8 AS recent,
          COALESCE(SUM(quantity) FILTER (WHERE created_at > ${since28} AND created_at <= ${since14}), 0)::float8 AS previous,
          COALESCE(SUM(quantity) FILTER (WHERE created_at > ${since90}), 0)::float8 AS "last90",
          EXISTS (SELECT 1 FROM stock_movements m WHERE m.product_id = c.product_id
            AND m.created_at > ${since28} AND m.created_at <= ${now} AND m.new_stock <= 0) AS stockout
        FROM consumption c GROUP BY product_id ORDER BY product_id`;
        const first = await tx.sale.aggregate({
          where: { status: 'activa', createdAt: { lte: now } },
          _min: { createdAt: true },
        });
        return [products, stats, first] as const;
      },
      { isolationLevel: 'RepeatableRead' },
    );
    const byId = new Map(stats.map((s) => [s.productId, s]));
    const items = products.map((p) =>
      calculate(
        {
          ...p,
          stock: Number(p.stock),
          minStock: Number(p.minStock),
          cost: Number(p.cost ?? 0),
        },
        byId.get(p.id),
        first._min.createdAt,
        now,
        settings,
      ),
    );
    const rank = { alta: 0, media: 1, baja: 2 };
    items.sort(
      (a, b) =>
        rank[a.priority] - rank[b.priority] ||
        b.recentSold - a.recentSold ||
        a.productId - b.productId,
    );
    // La fecha local invalida el cache cada día; los datos de negocio lo
    // invalidan inmediatamente al registrar ventas, anulaciones o entradas.
    const day = new Date(now.getTime() - 6 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          version: 1,
          day,
          settings,
          model: this.gemini.model,
          products,
          stats,
          items,
          first: first._min.createdAt,
        }),
      )
      .digest('hex');
    return {
      now,
      fingerprint,
      items,
      firstSaleAt: first._min.createdAt?.toISOString() ?? null,
    };
  }

  async analyze(
    token: string | undefined,
    settings: Settings,
    generate: boolean,
  ) {
    const user = await this.auth.currentUser(token);
    const snapshot = await this.snapshot(settings);
    const base = {
      generatedAt: snapshot.now.toISOString(),
      firstSaleAt: snapshot.firstSaleAt,
      settings,
      items: snapshot.items,
      estimatedTotal:
        Math.round(
          snapshot.items.reduce((sum, p) => sum + p.estimatedCost, 0) * 100,
        ) / 100,
      ai: {
        status: 'not_generated',
        configured: this.gemini.configured,
        model: this.gemini.model,
        summary: '',
        insights: [] as { productId: number; reason: string }[],
        generatedAt: null as string | null,
        analyzedProducts: 0,
        message: '',
      },
    };
    const cached = await this.prisma.suggestionAnalysis.findFirst({
      where: {
        fingerprint: snapshot.fingerprint,
        status: 'complete',
        createdAt: { gte: new Date(snapshot.now.getTime() - CACHE_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (cached?.payload) {
      try {
        const explanation = validateExplanation(
          cached.payload,
          snapshot.items.map((p) => p.productId),
        );
        base.ai = {
          ...base.ai,
          ...explanation,
          status: 'cached',
          generatedAt: cached.createdAt.toISOString(),
          analyzedProducts: Math.min(40, snapshot.items.length),
          message:
            'Análisis guardado; esta consulta no realizó otra llamada a Gemini.',
        };
        return base;
      } catch {
        /* Un cache inválido no impide consultar los cálculos. */
      }
    }
    if (!this.gemini.configured) {
      base.ai.message =
        'Gemini aún no está configurado. Se muestran recomendaciones calculadas con ventas reales; falta agregar GEMINI_API_KEY en el backend.';
      return base;
    }
    if (!generate || snapshot.items.length === 0 || !snapshot.firstSaleAt) {
      base.ai.message = !snapshot.firstSaleAt
        ? 'Todavía no hay ventas activas. Las cantidades se basan en el stock mínimo.'
        : 'Pulse Generar análisis con IA para interpretar estas recomendaciones.';
      return base;
    }
    // Bloqueo transaccional en PostgreSQL: el límite se comparte entre usuarios,
    // procesos y reinicios. Nunca mantener una transacción durante la llamada HTTP.
    const reservation = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(83041729)::text`;
      const now = new Date();
      const localDay = new Date(now.getTime() - 6 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const dayStart = new Date(`${localDay}T06:00:00.000Z`);
      const count = await tx.suggestionAnalysis.count({
        where: { createdAt: { gte: dayStart } },
      });
      if (count >= dailyLimit())
        return {
          message:
            'Se alcanzó el límite diario de análisis con IA. Los cálculos siguen disponibles; inténtelo mañana.',
        };
      const recent = await tx.suggestionAnalysis.findFirst({
        where: { createdAt: { gte: new Date(now.getTime() - 120_000) } },
      });
      if (recent)
        return {
          message:
            'Hay un análisis reciente o en curso. Espere dos minutos antes de generar otro; puede volver a consultar los resultados guardados.',
        };
      const record = await tx.suggestionAnalysis.create({
        data: {
          fingerprint: snapshot.fingerprint,
          userId: user.id,
          model: this.gemini.model,
        },
      });
      return { id: record.id };
    });
    if (!('id' in reservation)) {
      base.ai.status = 'limited';
      base.ai.message = reservation.message;
      return base;
    }
    const selected = snapshot.items.slice(0, 40);
    try {
      const explanation = await this.gemini.explain(selected, settings);
      await this.prisma.suggestionAnalysis.update({
        where: { id: reservation.id },
        data: {
          status: 'complete',
          payload: explanation as Prisma.InputJsonValue,
        },
      });
      base.ai = {
        ...base.ai,
        ...explanation,
        status: 'generated',
        generatedAt: new Date().toISOString(),
        analyzedProducts: selected.length,
        message: `Gemini interpretó ${selected.length} productos priorizados. Todos los productos se analizaron mediante cálculos; las cantidades no son modificadas por la IA.`,
      };
    } catch {
      await this.prisma.suggestionAnalysis.update({
        where: { id: reservation.id },
        data: { status: 'failed' },
      });
      base.ai.status = 'unavailable';
      base.ai.message =
        'No se pudo completar el análisis con Gemini. Revise la clave, el modelo y la cuota del proveedor. Los cálculos siguen disponibles. No se realizaron reintentos automáticos.';
    }
    return base;
  }
}
