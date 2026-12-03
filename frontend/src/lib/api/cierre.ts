import "server-only";
import { redirect, unstable_rethrow } from "next/navigation";
import { adaptarSesion, type ApiCashSession } from "@/lib/api/caja";
import type { SesionCaja, CierreCaja } from "@/lib/caja";
import { obtenerTokenSesion, SESSION_COOKIE } from "@/lib/session";

export type { CierreCaja };
export type ResumenCaja = {
  caja: SesionCaja;
  ventas: number;
  ventasEfectivo: number;
  ventasTarjeta: number;
  ventasFiado: number;
  abonosEfectivo: number;
  abonosTarjeta: number;
  esperado: number;
};
type ApiSummary = Omit<ResumenCaja, "caja"> & { caja: ApiCashSession };
class ErrorCaja extends Error {}

async function consultar<T>(ruta: string, body?: object): Promise<T> {
  const token = await obtenerTokenSesion();
  if (!token) redirect("/login");
  let response: Response;
  try {
    response = await fetch(
      `${process.env.API_URL ?? "http://localhost:3001"}/caja/${ruta}`,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      },
    );
  } catch (error) {
    unstable_rethrow(error);
    throw new ErrorCaja(
      "No se pudo conectar con el servicio de caja. Intente nuevamente.",
    );
  }
  if (response.status === 401) redirect("/login");
  const result = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
    message?: string | string[];
  } | null;
  if (!response.ok || result?.success !== true || result.data === undefined) {
    throw new ErrorCaja(
      Array.isArray(result?.message)
        ? result.message.join(". ")
        : (result?.message ?? "No se pudo consultar o guardar la caja."),
    );
  }
  return result.data;
}

function adaptarCierre(session: ApiCashSession): CierreCaja {
  if (session.status !== "cerrada" || !session.closedAt)
    throw new ErrorCaja("La API no confirmó el cierre de caja.");
  return {
    sessionId: session.id,
    userId: session.userId,
    openedAt: new Date(session.openedAt),
    closedAt: new Date(session.closedAt),
    initialAmount: session.initialAmount,
    expectedAmount: session.expectedAmount,
    actualAmount: session.actualAmount,
    difference: session.difference,
  };
}

export async function obtenerResumenCaja(): Promise<ResumenCaja | null> {
  const resumen = await consultar<ApiSummary | null>("resumen");
  return resumen ? { ...resumen, caja: adaptarSesion(resumen.caja) } : null;
}

export async function obtenerUltimoCierre(): Promise<CierreCaja | null> {
  const session = await consultar<ApiCashSession | null>("ultimo-cierre");
  return session ? adaptarCierre(session) : null;
}

export async function cerrarCaja(
  contado: number,
  sessionId: number,
): Promise<{ ok: true; cierre: CierreCaja } | { ok: false; error: string }> {
  try {
    const session = await consultar<ApiCashSession>("cerrar", {
      sessionId,
      actualAmount: contado,
    });
    return { ok: true, cierre: adaptarCierre(session) };
  } catch (error) {
    if (!(error instanceof ErrorCaja)) throw error;
    return { ok: false, error: error.message };
  }
}
