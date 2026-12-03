// Desglose del ISV para la factura.
// Los precios de la tienda ya traen el ISV incluido (RN-07), así que aquí
// se saca la base (precio sin impuesto) y el impuesto de cada tasa.
import { redondear } from "@/lib/cobro/carrito";

type Detalle = {
  productId: number;
  productName: string;
  unitType: "unidad" | "libra";
  quantity: number;
  unitPrice: number; // con ISV
  isvRate: number; // 0, 15 o 18
  subtotal: number; // con ISV
};

export type LineaFactura = Detalle & {
  precioSinIsv: number;
  totalSinIsv: number;
};

export type DesgloseFactura = {
  lineas: LineaFactura[];
  subtotal: number; // suma de los totales sin ISV
  exento: number; // productos sin ISV
  gravado15: number;
  gravado18: number;
  isv15: number;
  isv18: number;
  total: number; // lo que pagó el cliente
};

const sinIsv = (monto: number, tasa: number) =>
  tasa > 0 ? redondear(monto / (1 + tasa / 100)) : monto;

export function desglosarFactura(detalles: Detalle[]): DesgloseFactura {
  const lineas = detalles.map((d) => ({
    ...d,
    precioSinIsv: sinIsv(d.unitPrice, d.isvRate),
    totalSinIsv: sinIsv(d.subtotal, d.isvRate),
  }));

  const sumar = (filtro: (l: LineaFactura) => boolean, campo: "subtotal" | "totalSinIsv") =>
    redondear(lineas.filter(filtro).reduce((s, l) => s + l[campo], 0));

  const exento = sumar((l) => l.isvRate === 0, "subtotal");
  const gravado15 = sumar((l) => l.isvRate === 15, "totalSinIsv");
  const gravado18 = sumar((l) => l.isvRate === 18, "totalSinIsv");

  // El ISV de cada tasa es lo cobrado menos la base. Así la suma siempre
  // da exactamente el total que pagó el cliente, sin centavos de diferencia.
  const isv15 = redondear(sumar((l) => l.isvRate === 15, "subtotal") - gravado15);
  const isv18 = redondear(sumar((l) => l.isvRate === 18, "subtotal") - gravado18);

  const subtotal = redondear(exento + gravado15 + gravado18);

  return {
    lineas,
    subtotal,
    exento,
    gravado15,
    gravado18,
    isv15,
    isv18,
    total: redondear(subtotal + isv15 + isv18),
  };
}