// controlRunner.js — Orquesta la ejecución de un control sobre filas parseadas.
//
// Responsabilidades:
//   1. Para cada fila del input, buscar la fila correspondiente del mes anterior
//      en el índice de la sesión previa (si existe).
//   2. Llamar a controlDef.compute(input, period, prevRow).
//   3. Acumular un summary con totales y conteos de diferencias / flags.
//
// La persistencia a IndexedDB la hace el llamador (UI) usando db.js. Acá el motor es puro
// para que los tests no necesiten IndexedDB.

import { provisionVacaciones } from '../controls/provisionVacaciones.js';
import { redondear } from '../utils/currency.js';
import { indexPrevByEmployeeId } from './crossTemporal.js';

const TOLERANCIA_DIFERENCIA = 0.01;  // bajo esto se considera ruido de redondeo

/**
 * Ejecuta un control sobre filas ya normalizadas por el parser.
 *
 * @param {Object} opts
 * @param {Object}    [opts.controlDef=provisionVacaciones]
 * @param {string}     opts.period - 'YYYY-MM'
 * @param {Object[]}   opts.parsedRows - rows normalizadas (output del parser)
 * @param {Object[]}  [opts.prevRows=[]] - rows con resultado de la sesión final del mes anterior
 * @returns {{rows: Array<{input, result}>, summary: Object}}
 */
export function runControl({
  controlDef = provisionVacaciones,
  period,
  parsedRows,
  prevRows = [],
}) {
  if (!period || typeof period !== 'string') {
    throw new Error('runControl: period es requerido (formato YYYY-MM)');
  }
  if (!Array.isArray(parsedRows)) {
    throw new Error('runControl: parsedRows debe ser un array');
  }

  const prevIndex = indexPrevByEmployeeId(prevRows);
  const rows = [];

  let diferenciasDev      = 0;
  let diferenciasProvAnt  = 0;
  let cruzadasProvAnt     = 0;
  let flagsTotal          = 0;
  let flagsWarning        = 0;
  let flagsAlert          = 0;
  let flagsCritical       = 0;
  let provisionTotal      = 0;

  for (const input of parsedRows) {
    const prevRow = prevIndex.get(String(input.id_empleado)) || null;
    const result  = controlDef.compute(input, period, prevRow);
    rows.push({ input, result });

    if (Math.abs(result.difDev) > TOLERANCIA_DIFERENCIA) {
      diferenciasDev++;
    }
    if (result.difProvAnt !== null) {
      cruzadasProvAnt++;
      if (Math.abs(result.difProvAnt) > TOLERANCIA_DIFERENCIA) diferenciasProvAnt++;
    }
    for (const f of result.flags) {
      flagsTotal++;
      if (f.level === 'warning')  flagsWarning++;
      else if (f.level === 'alert')    flagsAlert++;
      else if (f.level === 'critical') flagsCritical++;
    }
    provisionTotal += result.provisionFinal;
  }

  return {
    rows,
    summary: {
      controlKey:        controlDef.key,
      period,
      total:             rows.length,
      diferenciasDev,
      diferenciasProvAnt,
      cruzadasProvAnt,
      sinCrucePrev:      rows.length - cruzadasProvAnt,
      flagsTotal,
      flagsWarning,
      flagsAlert,
      flagsCritical,
      provisionTotal:    redondear(provisionTotal),
    },
  };
}
