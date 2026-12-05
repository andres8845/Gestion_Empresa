import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { obtenerRecibo } from "@/lib/api/fiado";
import { obtenerDatosNegocio } from "@/lib/negocio";
import { numeroRecibo } from "@/lib/factura/recibo";
import { formatearFechaHora, formatearLempiras } from "@/lib/formato";
import { BotonImprimir } from "@/app/(sistema)/ventas/[id]/factura/boton-imprimir";

export const metadata: Metadata = {
  title: "Recibo de abono | Mercadito Daniela",
};

export default function ReciboPage({ params }: PageProps<"/fiado/abonos/[id]/recibo">) {
  return (
    <main className="flex flex-1 justify-center bg-fondo p-8 print:bg-white print:p-0">
      <Suspense fallback={<p className="text-texto-suave">Cargando recibo...</p>}>
        {params.then(({ id }) => (
          <Recibo id={Number(id)} />
        ))}
      </Suspense>
    </main>
  );
}

// Recibo de abono a una cuenta de fiado. No lleva ISV: el impuesto ya se
// cobró en la factura de la venta al crédito.
async function Recibo({ id }: { id: number }) {
  const recibo = await obtenerRecibo(id);
  if (!recibo) notFound();

  const negocio = obtenerDatosNegocio();
  const faltanDatos = !negocio.rtn || !negocio.direccion;

  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      {faltanDatos && (
        <p className="flex items-start gap-2 rounded-lg bg-aviso/10 px-4 py-3 text-sm text-aviso print:hidden">
          <TriangleAlert size={18} className="shrink-0" />
          Faltan datos del negocio (RTN o dirección). Agréguelos en el archivo frontend/.env.local.
        </p>
      )}

      <article className="rounded-2xl border border-borde bg-white p-6 font-mono text-sm print:rounded-none print:border-0 print:p-0">
        <header className="mb-4 text-center">
          <h1 className="font-sans text-xl font-bold uppercase">{negocio.nombre}</h1>
          {negocio.direccion && <p className="mt-1 text-xs">{negocio.direccion}</p>}
          {negocio.rtn && <p className="text-xs">R.T.N.: {negocio.rtn}</p>}

          <p className="mt-3 font-sans text-base font-bold">RECIBO DE ABONO</p>
          <p>N.º {numeroRecibo(recibo.id)}</p>
          <p>{formatearFechaHora(recibo.createdAt)}</p>
        </header>

        <dl className="flex flex-col gap-1 border-y border-dashed border-texto/40 py-3">
          <div className="flex justify-between gap-4">
            <dt>Cliente</dt>
            <dd className="text-right">
              {recibo.customerAlias ?? <span className="text-texto-suave">Cliente borrado</span>}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Forma de pago</dt>
            <dd className="text-right">
              {recibo.paymentMethod === "efectivo" ? "Efectivo" : "Tarjeta"}
              {recibo.cardLast4 && ` ****${recibo.cardLast4}`}
            </dd>
          </div>
          {recibo.cardHolder && (
            <div className="flex justify-between gap-4">
              <dt>Titular</dt>
              <dd className="text-right">{recibo.cardHolder}</dd>
            </div>
          )}
        </dl>

        <dl className="mt-3 flex flex-col gap-1">
          {recibo.balanceBefore !== null && <Fila etiqueta="Saldo anterior" valor={recibo.balanceBefore} />}
          <div className="flex justify-between text-base font-bold">
            <dt>ABONO</dt>
            <dd className="tabular-nums">{formatearLempiras(recibo.amount)}</dd>
          </div>
          {recibo.balanceAfter !== null && (
            <div className="mt-1 flex justify-between border-t border-dashed border-texto/40 pt-2 font-semibold">
              <dt>Saldo pendiente</dt>
              <dd className="tabular-nums">{formatearLempiras(recibo.balanceAfter)}</dd>
            </div>
          )}
        </dl>

        <footer className="mt-4 border-t border-dashed border-texto/40 pt-3 text-center">
          <p>Le atendió: <span className="capitalize">{recibo.username}</span></p>
          <p className="mt-2">¡Gracias por su pago!</p>
          <p className="mt-1 text-xs">Este recibo no es factura.</p>
        </footer>
      </article>

      <div className="flex gap-3 print:hidden">
        <BotonImprimir />
        <Link
          href="/fiado"
          className="flex h-12 flex-1 items-center justify-center rounded-xl bg-marca font-semibold text-white hover:bg-marca-oscuro"
        >
          Volver a Fiado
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