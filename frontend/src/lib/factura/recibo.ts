// Número que se muestra en el recibo de abono. Ej: id 25 -> "RA-000025"
export function numeroRecibo(id: number): string {
  return `RA-${String(id).padStart(6, "0")}`;
}