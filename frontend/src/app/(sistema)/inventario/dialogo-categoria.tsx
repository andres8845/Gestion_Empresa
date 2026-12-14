"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/modal";
import type { Categoria } from "@/lib/api/inventario";
import { crearCategoriaAction } from "./actions";

type Props = {
  categorias: Categoria[];
  onCerrar: () => void;
};

function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
}

// Agregar una categoría nueva (RN-12). Se muestran las que ya existen
// para no crear una repetida.
export function DialogoCategoria({ categorias, onCerrar }: Props) {
  const router = useRouter();
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState("");
  const [guardando, iniciar] = useTransition();

  const limpio = nombre.trim().replace(/\s+/g, " ");
  const repetida = categorias.find((c) => normalizar(c.name) === normalizar(limpio));
  const valido = limpio.length >= 2 && limpio.length <= 50 && !repetida;

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!valido) return;
    setError("");
    iniciar(async () => {
      const resultado = await crearCategoriaAction(limpio);
      if (resultado.error) {
        setError(resultado.error);
        return;
      }
      onCerrar();
      router.refresh();
    });
  }

  return (
    <Modal titulo="Nueva categoría" onCerrar={guardando ? () => {} : onCerrar}>
      <form onSubmit={guardar} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="nombre-categoria" className="text-sm font-medium">
            Nombre de la categoría
          </label>
          <input
            id="nombre-categoria"
            value={nombre}
            onChange={(e) => {
              setNombre(e.target.value.slice(0, 50));
              setError("");
            }}
            autoFocus
            autoComplete="off"
            placeholder="Ej: Limpieza"
            className="h-12 rounded-lg border border-borde px-4 text-lg outline-none focus:border-marca focus:ring-2 focus:ring-marca/30"
          />
          {repetida && (
            <p className="text-sm text-aviso">Ya existe la categoría &quot;{repetida.name}&quot;.</p>
          )}
        </div>

        <div>
          <p className="mb-2 text-sm text-texto-suave">Categorías que ya existen:</p>
          <div className="flex flex-wrap gap-1.5">
            {categorias.map((c) => (
              <span key={c.id} className="rounded-full bg-fondo px-2.5 py-1 text-xs font-medium">
                {c.name}
              </span>
            ))}
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-peligro/10 px-4 py-3 text-sm font-medium text-peligro">
            {error}
          </p>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCerrar}
            disabled={guardando}
            className="h-11 flex-1 rounded-lg border border-borde font-semibold hover:bg-fondo"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!valido || guardando}
            className="h-11 flex-1 rounded-lg bg-marca font-semibold text-white hover:bg-marca-oscuro disabled:opacity-50"
          >
            {guardando ? "Guardando..." : "Crear categoría"}
          </button>
        </div>
      </form>
    </Modal>
  );
}