import "server-only";
import { redirect } from "next/navigation";
import { obtenerTokenSesion, SESSION_COOKIE } from "@/lib/session";
import type { Categoria } from "@/lib/api/inventario";

const API_URL = process.env.API_URL ?? "http://localhost:3001";

export type ResultadoCategoria =
  | { ok: true; categoria: Categoria }
  | { ok: false; error: string };

// Crear una categoría nueva. La API revisa que el nombre no se repita.
export async function crearCategoria(nombre: string): Promise<ResultadoCategoria> {
  const token = await obtenerTokenSesion();
  if (!token) redirect("/login");

  let response: Response;
  try {
    response = await fetch(`${API_URL}/categorias`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
      },
      body: JSON.stringify({ name: nombre }),
      cache: "no-store",
    });
  } catch {
    return { ok: false, error: "No se pudo conectar con el servidor. Intente de nuevo." };
  }

  if (response.status === 401) redirect("/login");

  const result = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: Categoria;
    message?: string | string[];
  } | null;

  if (!response.ok || result?.success !== true || !result.data) {
    const mensaje = result?.message;
    return {
      ok: false,
      error: Array.isArray(mensaje)
        ? mensaje.join(". ")
        : mensaje ?? `No se pudo crear la categoría (HTTP ${response.status}).`,
    };
  }

  return { ok: true, categoria: result.data };
}