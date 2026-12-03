import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { obtenerVenta } from "@/lib/api/ventas";
import { obtenerDatosNegocio } from "@/lib/negocio";
import { desglosarFactura } from "@/lib/factura/impuestos";
import { formatearFechaHora, formatearLempiras } from "@/lib/formato";
import { BotonImprimir } from "./boton-imprimir";

export const metadata: Metadata = {
  title: "Factura | Mercadito Daniela",
};

const nombresPago = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  fiado: "Crédito (fiado)",
} as const;

export default function FacturaPage({ params }: PageProps<"/ventas/[id]/factura">) {
  return (
    <main className="flex flex-1 justify-center bg-fondo p-8 print:bg-white print:p-0">
      <Suspense fallback={<p className="text-texto-suave">Cargando factura...</p>}>
        {params.then(({ id }) => (
          <Factura id={Number(id)} />
        ))}
      </Suspense>
    </main>
  );
}

async function Factura({ id }: { id: number }) {
  const venta = Number.isInteger(id) ? await obtenerVenta(id) : null;
  if (!venta) notFound();

  const negocio = obtenerDatosNegocio();
  const desglose = desglosarFactura(venta.details);
  const faltanDatos = !negocio.rtn || !negocio.cai || !negocio.direccion;
  const fueFiado = venta.payments.some((p) => p.paymentMethod === "fiado");

  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <p className="flex items-center justify-center gap-2 font-semibold text-marca print:hidden">
        <CircleCheck size={22} />
        Venta guardada
      </p>

      {faltanDatos && (
        <p className="flex items-start gap-2 rounded-lg bg-aviso/10 px-4 py-3 text-sm text-aviso print:hidden">
          <TriangleAlert size={18} className="shrink-0" />
          Faltan datos del negocio (RTN, CAI o dirección). Agréguelos en el archivo frontend/.env.local.
        </p>
      )}

      {/* Factura: datos del negocio, CAI, detalle sin ISV y desglose del impuesto. */}
      <article className="rounded-2xl border border-borde bg-white p-6 font-mono text-sm print:rounded-none print:border-0 print:p-0">
        <header className="mb-4 text-center">
          <h1 className="font-sans text-xl font-bold uppercase">{negocio.nombre}</h1>
          {negocio.direccion && <p className="mt-1 text-xs">{negocio.direccion}</p>}
          {negocio.rtn && <p className="text-xs">R.T.N.: {negocio.rtn}</p>}
          {negocio.cai && <p className="text-xs break-all">CAI: {negocio.cai}</p>}

          <p className="mt-3 font-sans text-base font-bold">FACTURA</p>
          <p>N.º {venta.invoiceNumber}</p>
          <p>{formatearFechaHora(venta.createdAt)}</p>
          <p className="text-xs">{fueFiado ? "Crédito" : "Contado"}</p>
          {venta.status === "anulada" && (
            <p className="mt-2 font-bold text-peligro">*** VENTA ANULADA ***</p>
          )}
        </header>

        <table className="w-full border-y border-dashed border-texto/40">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 font-semibold">Cant. · Descripción · P. unit.</th>
              <th className="py-2 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody>
            {desglose.lineas.map((l) => (
              <tr key={l.productId} className="align-top">
                <td className="pb-2">
                  <p>
                    {l.productName}
                    {l.isvRate === 0 && <span className="text-texto-suave"> (E)</span>}
                  </p>
                  <p className="text-texto-suave">
                    {l.unitType === "libra" ? `${l.quantity.toFixed(2)} lb` : l.quantity} x{" "}
                    {formatearLempiras(l.precioSinIsv)}
                  </p>
                </td>
                <td className="pb-2 text-right tabular-nums">
                  {formatearLempiras(l.totalSinIsv)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-texto-suave">Precios sin ISV. (E) = exento.</p>

        {/* Desglose del impuesto: precio sin ISV + ISV = total */}
        <dl className="mt-3 flex flex-col gap-1">
          <Fila etiqueta="Sub-total" valor={desglose.subtotal} />
          <Fila etiqueta="Importe exento" valor={desglose.exento} />
          <Fila etiqueta="Importe gravado 15%" valor={desglose.gravado15} />
          <Fila etiqueta="Importe gravado 18%" valor={desglose.gravado18} />
          <Fila etiqueta="ISV 15%" valor={desglose.isv15} />
          <Fila etiqueta="ISV 18%" valor={desglose.isv18} />
          <div className="mt-1 flex justify-between border-t border-dashed border-texto/40 pt-2 text-base font-bold">
            <dt>TOTAL A PAGAR</dt>
            <dd className="tabular-nums">{formatearLempiras(venta.total)}</dd>
          </div>
        </dl>

        <dl className="mt-4 flex flex-col gap-1 border-t border-dashed border-texto/40 pt-3">
          {venta.payments.map((p) => (
            <div key={p.paymentMethod} className="flex justify-between">
              <dt>
                {nombresPago[p.paymentMethod]}
                {p.paymentMethod === "tarjeta" && p.cardLast4 && ` ****${p.cardLast4}`}
              </dt>
              <dd className="tabular-nums">{formatearLempiras(p.amount)}</dd>
            </div>
          ))}
          {venta.cashReceived > 0 && (
            <>
              <Fila etiqueta="Efectivo recibido" valor={venta.cashReceived} />
              <Fila etiqueta="Cambio" valor={venta.changeGiven} />
            </>
          )}
        </dl>

        <footer className="mt-4 border-t border-dashed border-texto/40 pt-3 text-center">
          <p>Le atendió: <span className="capitalize">{venta.username}</span></p>
          <p className="mt-2">¡Gracias por su compra!</p>
          <p className="mt-1 text-xs">La factura es beneficio de todos, exíjala.</p>
        </footer>
      </article>

      <div className="flex gap-3 print:hidden">
        <BotonImprimir />
        <Link
          href="/cobro"
          className="flex h-12 flex-1 items-center justify-center rounded-xl bg-marca font-semibold text-white hover:bg-marca-oscuro"
        >
          Nueva venta
        </Link>
      </div>
    </div>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <div className="flex justify-between">
      <dt>{etiqueta}</dt>
      <dd className="tabular-nums">{formatearLempiras(valor)}</dd>
    </div>
  );
}