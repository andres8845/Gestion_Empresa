"use server";

import { requerirUsuario } from "@/lib/api/usuarios";
import {
  ajustarStock,
  guardarProducto,
  registrarEntrada,
  type DatosProducto,
} from "@/lib/api/inventario";
import { crearCategoria } from "@/lib/api/categorias";

export async function guardarProductoAction(
  datos: DatosProducto,
  id: number | null,
): Promise<{ error?: string }> {
  await requerirUsuario();

  const resultado = await guardarProducto(datos, id);

  return resultado.ok
    ? {}
    : { error: resultado.error };
}

export async function registrarEntradaAction(
  id: number,
  cantidad: number,
  costo: number | null,
): Promise<{ error?: string }> {
  await requerirUsuario();

  const resultado = await registrarEntrada(
    id,
    cantidad,
    costo,
  );

  return resultado.ok
    ? {}
    : { error: resultado.error };
}

export async function ajustarStockAction(
  id: number,
  nuevoStock: number,
  motivo: string,
): Promise<{ error?: string }> {
  await requerirUsuario();

  const limpio = motivo
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 200);

  const resultado = await ajustarStock(
    id,
    nuevoStock,
    limpio,
  );

  return resultado.ok
    ? {}
    : { error: resultado.error };
}

// RN-12: agregar una categoría nueva.
export async function crearCategoriaAction(
  nombre: string,
): Promise<{ error?: string }> {
  await requerirUsuario();

  const limpio = nombre.trim().replace(/\s+/g, " ");
  if (limpio.length < 2 || limpio.length > 50) {
    return { error: "El nombre debe tener entre 2 y 50 letras." };
  }

  const resultado = await crearCategoria(limpio);

  return resultado.ok
    ? {}
    : { error: resultado.error };
}