"use server";

import { requerirUsuario } from "@/lib/api/usuarios";
import { cerrarCaja } from "@/lib/api/cierre";

const MONTO_MAXIMO = 1_000_000;

export async function cerrarCajaAction(
  contado: number,
  sessionId: number,
): Promise<{ error?: string }> {
  await requerirUsuario();
  if (!Number.isFinite(contado) || contado < 0 || contado > MONTO_MAXIMO) {
    return {
      error: "Revise el efectivo contado; debe estar entre cero y un millón.",
    };
  }
  const resultado = await cerrarCaja(contado, sessionId);
  return resultado.ok ? {} : { error: resultado.error };
}
