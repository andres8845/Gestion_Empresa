export type ParametrosSugerencias = {
  coverageDays: number;
  leadDays: number;
  safetyPercent: number;
};
export type ProductoSugerido = {
  productId: number;
  code: string;
  name: string;
  unitType: "unidad" | "libra";
  stock: number;
  minStock: number;
  totalSold: number;
  recentSold: number;
  previousSold: number;
  historyDays: number;
  avgDailySales: number;
  daysOfStock: number | null;
  suggestedQuantity: number;
  estimatedCost: number;
  costKnown: boolean;
  trend: "sin_base" | "subiendo" | "bajando" | "estable";
  action: "comprar" | "reducir" | "mantener";
  priority: "alta" | "media" | "baja";
  confidence: string;
  reason: string;
};
export type AnalisisSugerencias = {
  generatedAt: string;
  firstSaleAt: string | null;
  settings: ParametrosSugerencias;
  items: ProductoSugerido[];
  estimatedTotal: number;
  ai: {
    status: string;
    configured: boolean;
    model: string;
    summary: string;
    insights: { productId: number; reason: string }[];
    generatedAt: string | null;
    analyzedProducts: number;
    message: string;
  };
};
export type ResultadoSugerencias =
  | { data: AnalisisSugerencias; error?: never }
  | { error: string; data?: never };
