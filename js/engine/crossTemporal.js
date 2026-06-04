// crossTemporal.js — Índice rápido de la sesión final del mes anterior.
//
// El cruce temporal (provision_ant calculada vs reportada) ya está dentro de compute().
// Acá solo armamos un Map por id_empleado para evitar O(N²) en runControl.
//
// Cada row de la sesión previa puede venir como:
//   - { input: {id_empleado, ...}, result: {provisionFinal, saldoAntEfectivo, ...} }   ← formato controlRunner
//   - { employeeId, provisionFinal, ... }                                              ← formato compute() directo

/**
 * Construye Map<id_empleado, result> a partir de las rows de la sesión previa.
 *
 * @param {Array} prevRows
 * @returns {Map<string, Object>}
 */
export function indexPrevByEmployeeId(prevRows) {
  const map = new Map();
  if (!Array.isArray(prevRows)) return map;

  for (const row of prevRows) {
    const id = extractEmployeeId(row);
    if (id == null) continue;
    const result = row?.result ?? row;
    map.set(String(id), result);
  }
  return map;
}

function extractEmployeeId(row) {
  if (!row || typeof row !== 'object') return null;
  if (row.input?.id_empleado != null) return row.input.id_empleado;
  if (row.employeeId       != null) return row.employeeId;
  if (row.id_empleado      != null) return row.id_empleado;
  return null;
}
