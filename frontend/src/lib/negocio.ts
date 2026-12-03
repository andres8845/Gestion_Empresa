import "server-only";

// Datos del negocio que se imprimen en la factura.
// Se leen del archivo frontend/.env.local (que NO se sube a GitHub),
// porque el repositorio es público y son datos reales del dueño.

export type DatosNegocio = {
  nombre: string;
  direccion: string;
  rtn: string;
  cai: string;
};

export function obtenerDatosNegocio(): DatosNegocio {
  return {
    nombre: process.env.NEGOCIO_NOMBRE?.trim() || "Mercadito Daniela",
    direccion: process.env.NEGOCIO_DIRECCION?.trim() ?? "",
    rtn: process.env.NEGOCIO_RTN?.trim() ?? "",
    cai: process.env.NEGOCIO_CAI?.trim() ?? "",
  };
}