'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { unstable_rethrow } from 'next/navigation';
import {
  Sparkles,
  RefreshCw,
  ShoppingCart,
  PackageCheck,
  TrendingDown,
  ChevronRight,
} from 'lucide-react';
import { Modal } from '@/components/modal';
import { formatearFechaHora, formatearLempiras } from '@/lib/formato';
import type { ResultadoSugerencias } from '@/lib/sugerencias';
import { analizarSugerenciasAction } from './actions';

const cantidad = (n: number) =>
  new Intl.NumberFormat('es-HN', { maximumFractionDigits: 2 }).format(n);
const tendencias = {
  sin_base: 'Sin comparación suficiente',
  subiendo: 'En aumento',
  bajando: 'En descenso',
  estable: 'Estable',
};
const acciones = {
  comprar: 'Comprar',
  reducir: 'Reducir / posponer',
  mantener: 'Mantener',
};

export function PantallaSugerencias({
  inicial,
}: {
  inicial: ResultadoSugerencias;
}) {
  const [analisis, setAnalisis] = useState(inicial.data ?? null);
  const [error, setError] = useState(inicial.error ?? '');
  const [filtro, setFiltro] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const [pending, startTransition] = useTransition();
  const [mostrarAnalisis, setMostrarAnalisis] = useState(false);

  function consultar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const settings = {
      coverageDays: Number(form.get('coverageDays')),
      leadDays: Number(form.get('leadDays')),
      safetyPercent: Number(form.get('safetyPercent')),
    };
    // Un solo botón: recalcula y, si Gemini está configurado, también pide
    // la interpretación con IA. Sin llave de Gemini solo se ven los cálculos.
    // El resultado se ve en la tarjeta de abajo; no se abre ninguna ventana.
    setError('');
    startTransition(async () => {
      const resultado = await analizarSugerenciasAction(
        settings,
        true,
      ).catch((error): ResultadoSugerencias => {
        unstable_rethrow(error);
        return {
          error:
            'No se pudo completar la consulta. Recargue la página e intente nuevamente.',
        };
      });
      if (resultado.data) {
        setAnalisis(resultado.data);
      } else setError(resultado.error ?? 'No se pudo completar el análisis.');
    });
  }

  const items = analisis?.items ?? [];
  const visibles = items.filter(
    (p) =>
      (filtro === 'todos' || p.action === filtro) &&
      `${p.name} ${p.code}`
        .toLocaleLowerCase()
        .includes(busqueda.toLocaleLowerCase()),
  );
  const comprar = items.filter((p) => p.suggestedQuantity > 0);
  const faltanCostos = comprar.some((p) => !p.costKnown);
  const motivosIA = new Map(
    analisis?.ai.insights.map((p) => [p.productId, p.reason]) ?? [],
  );

  return (
    <>
      <form
        onSubmit={consultar}
        className="rounded-xl border border-borde bg-white p-5"
      >
        <fieldset disabled={pending} className="flex flex-wrap items-end gap-4">
          <legend className="mb-3 font-semibold">
            Planifique la próxima compra
          </legend>
          <label className="flex flex-col gap-1 text-sm">
            Días de cobertura
            <input
              className="w-36 rounded-lg border border-borde px-3 py-2"
              name="coverageDays"
              type="number"
              min={1}
              max={90}
              step={1}
              required
              defaultValue={7}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Entrega del proveedor (días)
            <input
              className="w-36 rounded-lg border border-borde px-3 py-2"
              name="leadDays"
              type="number"
              min={0}
              max={60}
              step={1}
              required
              defaultValue={2}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Reserva adicional (%)
            <input
              className="w-36 rounded-lg border border-borde px-3 py-2"
              name="safetyPercent"
              type="number"
              min={0}
              max={100}
              step={1}
              required
              defaultValue={20}
            />
          </label>
          <button
            type="submit"
            className="flex items-center gap-2 rounded-lg bg-marca px-4 py-2 text-sm font-medium text-white hover:bg-marca-oscuro disabled:opacity-50"
          >
            <RefreshCw size={16} className={pending ? 'animate-spin' : ''} />
            {pending ? 'Actualizando...' : 'Actualizar análisis'}
          </button>
        </fieldset>
        <p className="mt-3 text-sm text-texto-suave">
          Recalcula qué comprar con las ventas y el stock de hoy
          {analisis?.ai.configured ? ' y agrega la explicación de la IA' : ''}.
          Los valores iniciales son supuestos: ajústelos al plazo real de su
          proveedor.
        </p>
      </form>
      <div role="status" aria-live="polite">
        {pending && (
          <p className="text-marca">
            Consultando ventas y preparando recomendaciones...
          </p>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-peligro/30 bg-red-50 p-4 text-peligro"
        >
          {error}
        </p>
      )}
      {analisis && (
        <>
          <button
            type="button"
            onClick={() => setMostrarAnalisis(true)}
            disabled={pending}
            aria-haspopup="dialog"
            className="group flex w-full items-center gap-4 rounded-xl border border-marca/30 bg-white p-5 text-left shadow-sm transition hover:border-marca hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca disabled:opacity-50"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-green-100 text-marca">
              <Sparkles size={24} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold">
                Ver análisis completo
              </span>
              <span className="mt-1 block text-sm text-texto-suave">
                Resumen de IA, cantidades de compra y recomendaciones para{' '}
                {items.length} productos.
              </span>
              <span className="mt-2 inline-block rounded-full bg-green-100 px-2.5 py-1 text-xs font-medium text-marca">
                {analisis.ai.summary
                  ? 'Análisis de IA disponible'
                  : 'Cálculos disponibles'}
              </span>
              <span className="mt-2 ml-2 inline-block text-xs text-texto-suave">
                Actualizado el{' '}
                {formatearFechaHora(new Date(analisis.generatedAt))}
              </span>
            </span>
            <ChevronRight
              size={22}
              className="shrink-0 text-marca transition group-hover:translate-x-1"
              aria-hidden="true"
            />
          </button>
          {mostrarAnalisis && (
            <Modal
              titulo="Análisis de compras e inteligencia artificial"
              ancho="completo"
              onCerrar={() => setMostrarAnalisis(false)}
            >
              <div className="flex flex-col gap-6">
                <div className="grid gap-4 sm:grid-cols-3">
                  {[
                    {
                      label: 'Productos por reponer',
                      value: String(comprar.length),
                      Icon: ShoppingCart,
                    },
                    {
                      label: 'Compras para reducir o posponer',
                      value: String(
                        items.filter((p) => p.action === 'reducir').length,
                      ),
                      Icon: TrendingDown,
                    },
                    {
                      label: faltanCostos
                        ? 'Costo parcial estimado'
                        : 'Costo estimado de reposición',
                      value: formatearLempiras(analisis.estimatedTotal),
                      Icon: PackageCheck,
                    },
                  ].map(({ label, value, Icon }) => (
                    <div
                      key={label}
                      className="rounded-xl border border-borde bg-white p-5"
                    >
                      <Icon size={20} className="mb-2 text-marca" />
                      <p className="text-sm text-texto-suave">{label}</p>
                      <p className="mt-1 text-2xl font-bold">{value}</p>
                    </div>
                  ))}
                </div>
                <section
                  aria-label="Interpretación con inteligencia artificial"
                  className="rounded-xl border border-marca/30 bg-green-50 p-5"
                >
                  <h2 className="flex items-center gap-2 font-semibold">
                    <Sparkles size={20} />
                    {analisis.ai.summary
                      ? 'Interpretación de Gemini'
                      : 'Análisis con IA'}
                  </h2>
                  {analisis.ai.summary && (
                    <p className="mt-3 whitespace-pre-wrap">
                      {analisis.ai.summary}
                    </p>
                  )}
                  <p className="mt-2 text-sm text-texto-suave">
                    {analisis.ai.status === 'not_generated' &&
                    analisis.ai.configured &&
                    analisis.firstSaleAt
                      ? 'Pulse Actualizar análisis para que la IA interprete estas recomendaciones.'
                      : analisis.ai.message}
                  </p>
                  {analisis.ai.generatedAt && (
                    <p className="mt-2 text-xs text-texto-suave">
                      Generado el{' '}
                      {formatearFechaHora(new Date(analisis.ai.generatedAt))}.
                      Interpretación de hasta 40 productos priorizados;
                      cantidades calculadas para todo el catálogo.
                    </p>
                  )}
                </section>
                <div className="text-sm text-texto-suave">
                  <p>
                    Cálculos al{' '}
                    {formatearFechaHora(new Date(analisis.generatedAt))}:{' '}
                    {analisis.settings.coverageDays} días de cobertura +{' '}
                    {analisis.settings.leadDays} de entrega, con{' '}
                    {analisis.settings.safetyPercent}% de reserva.
                  </p>
                  <p className="mt-1">
                    Se considera todo el historial de ventas activas. La demanda
                    estimada pondera los últimos 14 días (70%) y hasta 90 días
                    (30%). Los paquetes se suman al producto base. Se excluyen
                    las ventas anuladas.
                  </p>
                  {!analisis.firstSaleAt && (
                    <p className="mt-2 text-aviso">
                      Aún no hay ventas activas: las cantidades responden
                      únicamente al stock mínimo.
                    </p>
                  )}
                  {faltanCostos && (
                    <p className="mt-2 text-aviso">
                      Faltan costos de algunos productos: el total de compra
                      está incompleto.
                    </p>
                  )}
                </div>
                <section className="overflow-hidden rounded-xl border border-borde bg-white">
                  <div className="flex flex-wrap gap-3 border-b border-borde p-4">
                    <label className="flex flex-1 items-center gap-2 text-sm">
                      Buscar
                      <input
                        value={busqueda}
                        onChange={(e) => setBusqueda(e.target.value)}
                        placeholder="Producto o código"
                        className="min-w-0 flex-1 rounded-lg border border-borde px-3 py-2"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      Mostrar
                      <select
                        value={filtro}
                        onChange={(e) => setFiltro(e.target.value)}
                        className="rounded-lg border border-borde px-3 py-2"
                      >
                        <option value="todos">Todos</option>
                        <option value="comprar">Comprar</option>
                        <option value="reducir">Reducir / posponer</option>
                        <option value="mantener">Mantener</option>
                      </select>
                    </label>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-240 text-left text-sm">
                      <caption className="sr-only">
                        Recomendaciones de reposición por producto
                      </caption>
                      <thead className="bg-fondo text-texto-suave">
                        <tr>
                          {[
                            'Producto',
                            'Stock',
                            'Venta diaria estimada',
                            'Días disponibles',
                            'Comprar',
                            'Costo estimado',
                            'Recomendación',
                          ].map((t) => (
                            <th key={t} className="p-4 font-medium">
                              {t}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visibles.map((p) => (
                          <tr
                            key={p.productId}
                            className="border-t border-borde align-top"
                          >
                            <td className="p-4">
                              <p className="font-semibold">{p.name}</p>
                              <p className="text-xs text-texto-suave">
                                {p.code} ·{' '}
                                {p.unitType === 'libra' ? 'Libras' : 'Unidades'}
                              </p>
                              <p className="mt-2 text-xs">
                                {tendencias[p.trend]}
                              </p>
                              <p className="mt-1 text-xs text-texto-suave">
                                Histórico: {cantidad(p.totalSold)} · Últimos 14
                                días: {cantidad(p.recentSold)}
                              </p>
                            </td>
                            <td
                              className={`p-4 ${p.stock <= 0 ? 'font-semibold text-peligro' : ''}`}
                            >
                              {cantidad(p.stock)}
                            </td>
                            <td className="p-4">{cantidad(p.avgDailySales)}</td>
                            <td className="p-4">
                              {p.daysOfStock === null
                                ? 'Sin demanda estimada'
                                : cantidad(p.daysOfStock)}
                            </td>
                            <td className="p-4 text-lg font-bold text-marca">
                              {cantidad(p.suggestedQuantity)}
                              <span className="block text-xs font-normal text-texto-suave">
                                {p.unitType === 'libra' ? 'lb' : 'unidades'}
                              </span>
                            </td>
                            <td className="p-4">
                              {p.costKnown
                                ? formatearLempiras(p.estimatedCost)
                                : 'Sin costo registrado'}
                            </td>
                            <td className="max-w-md p-4">
                              <span
                                className={`inline-block rounded px-2 py-1 text-xs font-semibold ${p.priority === 'alta' ? 'bg-red-100 text-peligro' : 'bg-fondo'}`}
                              >
                                {acciones[p.action]} · Prioridad {p.priority}
                              </span>
                              <p className="mt-2">{p.reason}</p>
                              {motivosIA.has(p.productId) && (
                                <p className="mt-2 text-marca">
                                  <span className="font-semibold">IA: </span>
                                  {motivosIA.get(p.productId)}
                                </p>
                              )}
                              {p.confidence === 'baja' && (
                                <p className="mt-2 text-xs text-aviso">
                                  Confianza baja: revise el historial y posibles
                                  agotamientos antes de comprar.
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!visibles.length && (
                    <p className="p-8 text-center text-texto-suave">
                      {items.length
                        ? 'No hay productos con estos filtros.'
                        : 'No hay productos base activos para analizar.'}
                    </p>
                  )}
                </section>
                <p className="text-xs text-texto-suave">
                  Las cantidades son estimaciones y no generan órdenes de
                  compra. Revise pedidos pendientes, caducidad y presupuesto
                  antes de confirmar una compra.
                </p>
                <div className="flex justify-end border-t border-borde pt-4">
                  <button
                    type="button"
                    onClick={() => setMostrarAnalisis(false)}
                    className="rounded-lg bg-marca px-5 py-2.5 font-medium text-white hover:bg-marca-oscuro"
                  >
                    Cerrar análisis
                  </button>
                </div>
              </div>
            </Modal>
          )}
        </>
      )}
    </>
  );
}