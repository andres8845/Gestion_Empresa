export type SesionCaja = {
  id: number;
  user_id: number;
  opened_at: Date;
  closed_at: Date | null;
  initial_amount: number;
  expected_amount: number | null;
  actual_amount: number | null;
  difference: number | null;
  status: "abierta" | "cerrada";
};

export type CierreCaja = {
  sessionId: number;
  userId: number;
  openedAt: Date;
  closedAt: Date;
  initialAmount: number;
  expectedAmount: number | null;
  actualAmount: number | null;
  difference: number | null;
};
