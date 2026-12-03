import type { Metadata } from "next";
import { Suspense } from "react";
import { consultarSugerencias } from "@/lib/api/sugerencias";
import { PantallaSugerencias } from "./pantalla-sugerencias";

export const metadata: Metadata = { title: "Sugerencias | Mercadito Daniela" };

export default function SugerenciasPage() {
  return (
    <main className="flex flex-1 flex-col gap-6 bg-fondo p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold">Sugerencias de compra</h1>
        <p className="text-texto-suave">
          Decida qué reponer, cuánto comprar y qué compras pueden esperar.
        </p>
      </div>
      <Suspense
        fallback={
          <p className="text-texto-suave">Analizando ventas e inventario...</p>
        }
      >
        <Contenido />
      </Suspense>
    </main>
  );
}

async function Contenido() {
  const resultado = await consultarSugerencias({
    coverageDays: 7,
    leadDays: 2,
    safetyPercent: 20,
  });
  return <PantallaSugerencias inicial={resultado} />;
}
