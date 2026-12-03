const DAY = 86_400_000;

export type Settings = {
  coverageDays: number;
  leadDays: number;
  safetyPercent: number;
};
export type SalesStats = {
  productId: number;
  total: number;
  recent: number;
  previous: number;
  last90: number;
  stockout: boolean;
};
export type StockProduct = {
  id: number;
  code: string;
  name: string;
  stock: number;
  minStock: number;
  cost: number;
  unitType: 'unidad' | 'libra';
  createdAt: Date;
};
export type Recommendation = ReturnType<typeof calculate>;

export function calculate(
  product: StockProduct,
  stats: SalesStats | undefined,
  firstSale: Date | null,
  now: Date,
  settings: Settings,
) {
  const start = Math.max(
    product.createdAt.getTime(),
    firstSale?.getTime() ?? now.getTime(),
  );
  const historyDays = Math.max(1, Math.ceil((now.getTime() - start) / DAY));
  const recentDays = Math.min(14, historyDays);
  const previousDays = Math.min(14, Math.max(0, historyDays - 14));
  const recent = stats?.recent ?? 0;
  const previous = stats?.previous ?? 0;
  const recentRate = recent / recentDays;
  const previousRate = previousDays ? previous / previousDays : 0;
  const historicalRate = (stats?.last90 ?? 0) / Math.min(90, historyDays);
  // El promedio reciente pesa más; no se diluye la demanda con años antiguos.
  const daily = recentRate * 0.7 + historicalRate * 0.3;
  const trend =
    previousDays < 7
      ? 'sin_base'
      : previousRate === 0
        ? recentRate > 0
          ? 'subiendo'
          : 'estable'
        : recentRate > previousRate * 1.2
          ? 'subiendo'
          : recentRate < previousRate * 0.8
            ? 'bajando'
            : 'estable';
  const daysOfStock = daily > 0 ? Math.max(0, product.stock) / daily : null;
  const target = Math.max(
    product.minStock,
    daily *
      (settings.coverageDays + settings.leadDays) *
      (1 + settings.safetyPercent / 100),
  );
  const needed = Math.max(0, target - product.stock);
  const quantity = Math.max(
    0,
    product.unitType === 'unidad'
      ? Math.ceil(needed - 1e-9)
      : Math.ceil(needed * 100 - 1e-9) / 100,
  );
  const insufficientHistory =
    !firstSale ||
    historyDays < 14 ||
    product.stock <= 0 ||
    (stats?.stockout ?? false);
  const action =
    quantity > 0
      ? 'comprar'
      : recent === 0 ||
          trend === 'bajando' ||
          (daysOfStock !== null &&
            daysOfStock > (settings.coverageDays + settings.leadDays) * 2)
        ? 'reducir'
        : 'mantener';
  const priority: 'baja' | 'alta' | 'media' =
    quantity === 0
      ? 'baja'
      : product.stock <= 0 ||
          (daysOfStock !== null && daysOfStock <= settings.leadDays)
        ? 'alta'
        : 'media';
  let reason =
    quantity > 0
      ? `Reponer ${quantity} ${product.unitType === 'libra' ? 'lb' : 'unidades'} para cubrir ${settings.coverageDays} días, ${settings.leadDays} de entrega y ${settings.safetyPercent}% de reserva; se respeta el stock mínimo.`
      : action === 'reducir'
        ? 'No comprar por ahora: poca rotación, demanda en descenso o existencias suficientes para varios períodos.'
        : 'Las existencias cubren el período seleccionado. Mantener la compra en espera.';
  if (recent === 0 && quantity > 0)
    reason +=
      ' Sin ventas recientes: la reposición responde al mínimo o al historial anterior; revisar antes de comprar.';
  if (stats?.stockout)
    reason +=
      ' Hubo existencias agotadas o negativas recientemente: las ventas pueden subestimar la demanda.';
  return {
    productId: product.id,
    code: product.code,
    name: product.name,
    unitType: product.unitType,
    stock: product.stock,
    minStock: product.minStock,
    totalSold: stats?.total ?? 0,
    recentSold: recent,
    previousSold: previous,
    historyDays,
    avgDailySales: Math.round(daily * 10000) / 10000,
    daysOfStock:
      daysOfStock === null ? null : Math.round(daysOfStock * 10) / 10,
    suggestedQuantity: quantity,
    estimatedCost: Math.round(quantity * product.cost * 100) / 100,
    costKnown: product.cost > 0,
    trend,
    action,
    priority,
    confidence: insufficientHistory ? 'baja' : 'media',
    reason,
  };
}
