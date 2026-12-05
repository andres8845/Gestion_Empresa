import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { listarVentas } from "@/lib/api/ventas";
import { listarRecibos } from "@/lib/api/fiado";
import { HistorialVentas } from "./historial-ventas";
import { HistorialAbonos } from "./historial-abonos";

export const metadata: Metadata = {
  title: "Ventas | Mercadito Daniela",
};

// La API devuelve como máximo las 100 ventas más recientes.
const LIMITE = 100;

type Tipo = "ventas" | "abonos";

export default function VentasPage({ searchParams }: PageProps<"/ventas">) {
  return (
    <main className="flex flex-1 flex-col gap-6 bg-fondo p-6">
      <div>
        <h1 className="text-2xl font-bold">Ventas</h1>
        <p className="text-texto-suave">
          Facturas de venta y recibos de abono de fiado. Desde aquí puede imprimirlos o anular una venta.
        </p>
      </div>

      <Suspense fallback={<p className="text-texto-suave">Cargando...</p>}>
        {searchParams.then(({ tipo }) => (
          <Contenido tipo={tipo === "abonos" ? "abonos" : "ventas"} />
        ))}
      </Suspense>
    </main>
  );
}

async function Contenido({ tipo }: { tipo: Tipo }) {
  return (
    <div className="flex flex-col gap-5">
      {/* Tipo de documento */}
      <nav className="flex w-fit rounded-lg border border-borde bg-white p-1" aria-label="Tipo de documento">
        {(
          [
            ["ventas", "Facturas de venta", "/ventas"],
            ["abonos", "Recibos de abono", "/ventas?tipo=abonos"],
          ] as const
        ).map(([valor, texto, href]) => (
          <Link
            key={valor}
            href={href}
            aria-current={tipo === valor ? "page" : undefined}
            className={`rounded-md px-4 py-2 text-sm font-semibold ${
              tipo === valor ? "bg-marca text-white" : "hover:bg-fondo"
            }`}
          >
            {texto}
          </Link>
        ))}
      </nav>

      {tipo === "ventas" ? (
        <HistorialVentas ventas={await listarVentas(LIMITE)} limite={LIMITE} />
      ) : (
        <HistorialAbonos recibos={await listarRecibos()} />
      )}
    </div>
  );
}