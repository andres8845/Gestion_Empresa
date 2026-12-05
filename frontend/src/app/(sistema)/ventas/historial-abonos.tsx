"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ReceiptText, Search } from "lucide-react";
import { formatearFechaHora, formatearLempiras } from "@/lib/formato";
import { redondear } from "@/lib/cobro/carrito";
import { numeroRecibo } from "@/lib/factura/recibo";
import type { AbonoFiado } from "@/lib/api/fiado";

type Periodo = "hoy" | "ayer" | "semana" | "todas";
type Metodo = "todos" | "efectivo" | "tarjeta";

// Día de una fecha en hora de Honduras, como "2026-11-18".
const formatoDia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Tegucigalpa" });
const claveDia = (fecha: Date) => formatoDia.format(fecha);
const haceDias = (dias: number) => claveDia(new Date(Date.now() - dias * 86_400_000));

function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

// Historial de recibos de abono de fiado (pagos de clientes a su cuenta).
export function HistorialAbonos({ recibos }: { recibos: AbonoFiado[] }) {
  const [periodo, setPeriodo] = useState<Periodo>("hoy");
  const [metodo, setMetodo] = useState<Metodo>("todos");
  const [busqueda, setBusqueda] = useState("");

  const filtrados = useMemo(() => {
    const hoy = haceDias(0);
    const ayer = haceDias(1);
    const semana = haceDias(6);
    const buscado = normalizar(busqueda);

    return recibos.filter((r) => {
      const dia = claveDia(r.createdAt);
      if (periodo === "hoy" && dia !== hoy) return false;
      if (periodo === "ayer" && dia !== ayer) return false;
      if (periodo === "semana" && dia < semana) return false;
      if (metodo !== "todos" && r.paymentMethod !== metodo) return false;
      if (buscado) {
        const enNumero = normalizar(numeroRecibo(r.id)).includes(buscado);
        const enCliente = normalizar(r.customerAlias ?? "").includes(buscado);
        const enUsuario = normalizar(r.username).includes(buscado);
        if (!enNumero && !enCliente && !enUsuario) return false;
      }
      return true;
    });
  }, [recibos, periodo, metodo, busqueda]);

  const resumen = useMemo(() => {
    let efectivo = 0;
    let tarjeta = 0;
    for (const r of filtrados) {
      if (r.paymentMethod === "efectivo") efectivo += r.amount;
      else tarjeta += r.amount;
    }
    return {
      cantidad: filtrados.length,
      total: redondear(efectivo + tarjeta),
      efectivo: redondear(efectivo),
      tarjeta: redondear(tarjeta),
    };
  }, [filtrados]);

  return (
    <div className="flex flex-col gap-5">
      {/* ---------- Resumen ---------- */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tarjeta titulo="Total abonado" valor={formatearLempiras(resumen.total)} destacada />
        <Tarjeta titulo="Recibos" valor={String(resumen.cantidad)} />
        <Tarjeta titulo="Efectivo" valor={formatearLempiras(resumen.efectivo)} />
        <Tarjeta titulo="Tarjeta" valor={formatearLempiras(resumen.tarjeta)} />
      </div>

      {/* ---------- Filtros ---------- */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border border-borde bg-white p-1" role="radiogroup" aria-label="Periodo">
          {(
            [
              ["hoy", "Hoy"],
              ["ayer", "Ayer"],
              ["semana", "7 días"],
              ["todas", "Todas"],
            ] as const
          ).map(([valor, texto]) => (
            <button
              key={valor}
              type="button"
              role="radio"
              aria-checked={periodo === valor}
              onClick={() => setPeriodo(valor)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                periodo === valor ? "bg-marca text-white" : "hover:bg-fondo"
              }`}
            >
              {texto}
            </button>
          ))}
        </div>

        <select
          value={metodo}
          onChange={(e) => setMetodo(e.target.value as Metodo)}
          aria-label="Forma de pago"
          className="h-10 rounded-lg border border-borde bg-white px-3 text-sm"
        >
          <option value="todos">Todas las formas de pago</option>
          <option value="efectivo">Con efectivo</option>
          <option value="tarjeta">Con tarjeta</option>
        </select>

        <div className="flex h-10 min-w-64 flex-1 items-center gap-2 rounded-lg border border-borde bg-white px-3 focus-within:border-marca">
          <Search size={18} className="text-texto-suave" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            aria-label="Buscar recibo"
            placeholder="Buscar por recibo, cliente o usuario"
            className="h-full flex-1 bg-transparent text-sm outline-none"
          />
        </div>
      </div>

      {/* ---------- Tabla ---------- */}
      <div className="overflow-hidden rounded-xl border border-borde bg-white">
        {filtrados.length === 0 ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center text-texto-suave">
            <ReceiptText size={36} strokeWidth={1.5} />
            <p>No hay recibos de abono con estos filtros.</p>
            {periodo !== "todas" && (
              <button
                type="button"
                onClick={() => setPeriodo("todas")}
                className="font-semibold text-marca hover:underline"
              >
                Ver todas las fechas
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-borde bg-fondo/60 text-left text-texto-suave">
              <tr>
                <th className="px-3 py-2.5 font-medium">Recibo</th>
                <th className="px-3 py-2.5 font-medium">Fecha y hora</th>
                <th className="px-3 py-2.5 font-medium">Cliente</th>
                <th className="px-3 py-2.5 font-medium">Atendió</th>
                <th className="px-3 py-2.5 font-medium">Pago</th>
                <th className="px-3 py-2.5 text-right font-medium">Abono</th>
                <th className="px-3 py-2.5 text-right font-medium">Queda debiendo</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {filtrados.map((r) => (
                <tr key={r.id} className="border-b border-borde/60 last:border-0 hover:bg-fondo/50">
                  <td className="px-3 py-3 font-mono font-medium">{numeroRecibo(r.id)}</td>
                  <td className="px-3 py-3 whitespace-nowrap">{formatearFechaHora(r.createdAt)}</td>
                  <td className="px-3 py-3">
                    {r.customerAlias ?? <span className="text-texto-suave italic">Cliente borrado</span>}
                  </td>
                  <td className="px-3 py-3 capitalize">{r.username}</td>
                  <td className="px-3 py-3">
                    <span className="rounded-full bg-fondo px-2 py-0.5 text-xs font-medium">
                      {r.paymentMethod === "efectivo" ? "Efectivo" : `Tarjeta${r.cardLast4 ? ` ****${r.cardLast4}` : ""}`}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                    {formatearLempiras(r.amount)}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap text-texto-suave tabular-nums">
                    {r.balanceAfter === null ? "" : formatearLempiras(r.balanceAfter)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Link
                      href={`/fiado/abonos/${r.id}/recibo`}
                      className="rounded-lg border border-borde px-3 py-1.5 text-xs font-semibold hover:border-marca hover:text-marca"
                    >
                      Recibo
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Tarjeta({ titulo, valor, destacada }: { titulo: string; valor: string; destacada?: boolean }) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        destacada ? "border-marca bg-marca text-white" : "border-borde bg-white"
      }`}
    >
      <p className={`text-sm ${destacada ? "text-white/80" : "text-texto-suave"}`}>{titulo}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{valor}</p>
    </div>
  );
}