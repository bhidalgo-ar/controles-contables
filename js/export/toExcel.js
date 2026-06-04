// toExcel.js — Exporta los resultados de un control a un .xlsx descargable.
// Browser-only (usa XLSX global desde CDN).

import { periodToLabel } from '../utils/dates.js';

/* global XLSX */

/**
 * Genera y descarga un .xlsx con dos hojas: Resumen y Resultados.
 *
 * @param {Object} opts
 * @param {string} opts.clientName
 * @param {string} opts.period - 'YYYY-MM'
 * @param {Array}  opts.rows   - [{input, result}, ...]
 * @param {Object} opts.summary
 */
export function exportResults({ clientName, period, rows, summary }) {
  if (typeof XLSX === 'undefined') {
    throw new Error('SheetJS no está disponible. Verificá la conexión a internet.');
  }

  const wb = XLSX.utils.book_new();

  // ── Hoja Resumen ────────────────────────────────────────────────────────────
  const resumenAoa = [
    ['Controles Contables — Hidalgo & Asociados'],
    [],
    ['Empresa',                          clientName],
    ['Período',                          periodToLabel(period)],
    ['Control',                          summary.controlKey],
    ['Generado',                         new Date().toISOString().slice(0, 16).replace('T', ' ')],
    [],
    ['Empleados procesados',             summary.total],
    [],
    ['DIFERENCIAS DE CÁLCULO (críticas)'],
    ['  Filas con diferencia real',      summary.diferenciasDev],
    ['  Total $ impacto contable',       summary.totalPesosDif],
    [],
    ['DIFERENCIAS EN PROVISIÓN ANTERIOR (cruce temporal)'],
    ['  Filas con diferencia',           summary.diferenciasProvAnt],
    ['  Cruzadas vs mes anterior',       summary.cruzadasProvAnt],
    ['  Sin cruce previo',               summary.sinCrucePrev],
    [],
    ['SALDOS ALTOS (informativos, no son errores)'],
    ['  Total empleados con saldo viejo > teóricos', summary.flagsTotal],
    ['    > 1× del año (warning)',       summary.flagsWarning],
    ['    > 2× del año (alert)',         summary.flagsAlert],
    ['    > 3× del año (critical)',      summary.flagsCritical],
    [],
    ['PROVISIÓN TOTAL CALCULADA',        summary.provisionTotal],
  ];
  const wsResumen = XLSX.utils.aoa_to_sheet(resumenAoa);
  wsResumen['!cols'] = [{ wch: 42 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen');

  // ── Hoja Resultados ─────────────────────────────────────────────────────────
  const headers = [
    'Legajo', 'Fec. alta', 'Regla',
    'Base cálculo', 'Días teóricos',
    'Días dev. calc.', 'Días dev. ERP', 'Dif. días',
    'Días gozados', 'Días ant.', 'Saldo ant. efectivo',
    'Valor día',
    'Provisión dev. calc.', 'Provisión dev. ERP', 'Dif. provisión $',
    'Provisión ant. calc.', 'Provisión ant. ERP', 'Dif. prov. ant.',
    'Provisión total',
    'Flags',
  ];
  const dataRows = rows.map(({ input, result }) => [
    input.id_empleado,
    input.fec_alta_empleado,
    result.aplicaProrrateo ? 'Prorrateo 1/20' : 'Proporcional al mes',
    input.base_calculo,
    input.dias_teoricos,
    result.devEfectivos,
    input.dias_devengados,
    result.difDev,
    input.dias_gozados ?? 0,
    input.dias_ant ?? 0,
    result.saldoAntEfectivo,
    result.valorDia,
    result.provisionDev,
    result.provisionDevErp,
    result.difProvisionDev,
    result.provisionAntCalc,
    input.provision_ant ?? 0,
    result.difProvAnt,
    result.provisionFinal,
    result.flags.map(f => `[${f.level}] ${f.msg}`).join(' · '),
  ]);
  const wsResults = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
  wsResults['!cols'] = headers.map((h, i) => ({
    wch: i === 0 ? 10 : i === headers.length - 1 ? 50 : 16,
  }));
  XLSX.utils.book_append_sheet(wb, wsResults, 'Resultados');

  const fileName = `controles-contables_${slugify(clientName)}_${summary.controlKey}_${period}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

function slugify(s) {
  return String(s)
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'sin-nombre';
}
