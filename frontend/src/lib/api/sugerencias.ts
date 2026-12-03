import "server-only";
import { redirect, unstable_rethrow } from "next/navigation";
import { obtenerTokenSesion, SESSION_COOKIE } from "@/lib/session";
import type {
  ParametrosSugerencias,
  ResultadoSugerencias,
  AnalisisSugerencias,
} from "@/lib/sugerencias";

export async function consultarSugerencias(
  settings: ParametrosSugerencias,
  generar = false,
): Promise<ResultadoSugerencias> {
  const token = await obtenerTokenSesion();
  if (!token) redirect("/login");
  const query = new URLSearchParams(
    Object.entries(settings).map(([key, value]) => [key, String(value)]),
  );
  let response: Response;
  try {
    response = await fetch(
      `${process.env.API_URL ?? "http://localhost:3001"}/sugerencias${generar ? "/analizar" : `?${query}`}`,
      {
        method: generar ? "POST" : "GET",
        headers: {
          Cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
          ...(generar ? { "Content-Type": "application/json" } : {}),
        },
        ...(generar ? { body: JSON.stringify(settings) } : {}),
        cache: "no-store",
        signal: AbortSignal.timeout(45_000),
      },
    );
  } catch (error) {
    unstable_rethrow(error);
    return {
      error:
        "No se pudo conectar con el servicio de sugerencias. Intente de nuevo.",
    };
  }
  if (response.status === 401) redirect("/login");
  const result = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: AnalisisSugerencias;
    message?: string | string[];
  } | null;
  if (!response.ok || !result?.success || !result.data) {
    return {
      error:
        response.status === 400
          ? "Revise los parámetros: cobertura de 1 a 90 días, entrega de 0 a 60 y reserva de 0 a 100%."
          : "No se pudieron consultar las sugerencias. Verifique que el backend y sus migraciones estén actualizados.",
    };
  }
  return { data: result.data };
}
