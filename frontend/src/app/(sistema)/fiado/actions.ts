"use server";

import { requerirUsuario } from "@/lib/api/usuarios";
import { revalidatePath } from "next/cache";
import { eliminarCliente, registrarAbono, type DatosAbono } from "@/lib/api/fiado";
import { validarTarjeta } from "@/lib/cobro/pago";

export async function registrarAbonoAction(
  customerId: number,
  datos: DatosAbono,
): Promise<{ error?: string; reciboId?: number }> {
  await requerirUsuario();
  if (datos.metodo !== "efectivo" && datos.metodo !== "tarjeta") {
    return { error: "Forma de pago inválida." };
  }
  if (datos.metodo === "tarjeta") {
    const error = validarTarjeta(datos.tarjetaUltimos4 ?? "", datos.tarjetaTitular ?? "");
    if (error) return { error };
  }
  const resultado = await registrarAbono(customerId, datos);
  if (!resultado.ok) return { error: resultado.error };
  revalidatePath("/fiado");
  revalidatePath("/ventas");
  return { reciboId: resultado.reciboId };
}

export async function eliminarClienteAction(
  customerId: number,
): Promise<{ error?: string }> {
  await requerirUsuario();
  const resultado = await eliminarCliente(customerId);
  if (resultado.ok) {
    revalidatePath("/fiado");
    revalidatePath("/ventas");
  }
  return resultado.ok ? {} : { error: resultado.error };
}