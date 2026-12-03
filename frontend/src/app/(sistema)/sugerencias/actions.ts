"use server";

import { consultarSugerencias } from "@/lib/api/sugerencias";
import type {
  ParametrosSugerencias,
  ResultadoSugerencias,
} from "@/lib/sugerencias";

export async function analizarSugerenciasAction(
  settings: ParametrosSugerencias,
  generar: boolean,
): Promise<ResultadoSugerencias> {
  // El backend valida la sesión y los parámetros tanto en GET como en POST.
  return consultarSugerencias(settings, generar === true);
}
