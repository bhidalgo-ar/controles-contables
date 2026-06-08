// provisionVacaciones.js — Definición del control "Provisión de Vacaciones"
//
// El motor (controlRunner) consume:
//   - inputFields[] : campos esperados del Excel del empleado (mapeo wizard)
//   - erpFields[]   : campos esperados del export del ERP (cruce calculado-vs-ERP) — BLOQUEADO
//   - compute(row, period, prevRow) : calcula la fila + cruces + flags
//
// Reglas funcionales H&A (ver memory/project_formula_provision_vacaciones.md):
//   1. Devengamiento bruto:
//      - alta ≤ 02/julio del año del período  → dias_teoricos × (mes_period / 12)
//      - alta > 02/julio del año del período  → días corridos(alta, fec_corte) / 20
//        (regla LCT art. 153: 1 día cada 20 trabajados cuando no se cumple el 50% del año)
//   2. Descuento de días gozados:
//      - Primero contra dias_ant (saldo de años anteriores).
//      - El remanente se descuenta del devengado bruto.
//   3. Valuación: valor_dia = base_calculo / 25  (Art. 155 LCT, no es /30).
//   4. Cruces:
//      - dev_efectivos calculado vs dias_devengados del Excel.
//      - provision_ant calculada (desde sesión final del mes anterior) vs provision_ant del Excel.
//   5. Flags por fila (no son errores, son alertas a revisar):
//      - tipo ≠ 1                              → info
//      - dias_ant > dias_teoricos              → warning
//      - dias_ant > 2 × dias_teoricos          → alert
//      - dias_ant > 3 × dias_teoricos          → critical

import { redondear } from '../utils/currency.js';

export const DIVISOR_DIA_VACACIONES  = 25;
export const DIVISOR_DIAS_TRABAJADOS = 20;
export const LIMITE_PRORRATEO_MES    = 7;  // julio
export const LIMITE_PRORRATEO_DIA    = 2;

export const provisionVacaciones = {
  key:     'provisionVacaciones',
  name:    'Provisión de Vacaciones',
  version: 1,

  inputFields: [
    { key: 'id_empleado',       label: 'Legajo',                type: 'string', required: true  },
    { key: 'fec_alta_empleado', label: 'Fecha de alta',         type: 'date',   required: true  },
    { key: 'fec_pago',          label: 'Fecha de pago',         type: 'date',   required: false },
    { key: 'fec_imputacion',    label: 'Fecha de imputación',   type: 'date',   required: true  },
    { key: 'tipo',              label: 'Tipo',                  type: 'number', required: true  },
    { key: 'base_calculo',      label: 'Base de cálculo',       type: 'number', required: true  },
    { key: 'dias_teoricos',     label: 'Días teóricos',         type: 'number', required: true  },
    { key: 'dias_devengados',   label: 'Días devengados ERP',   type: 'number', required: true  },
    { key: 'dias_gozados',      label: 'Días gozados',          type: 'number', required: false },
    { key: 'dias_pagados',      label: 'Días pagados',          type: 'number', required: false },
    { key: 'dias_ant',          label: 'Días año anterior',     type: 'number', required: false },
    { key: 'provision_ant',     label: 'Provisión anterior',    type: 'number', required: false },
  ],

  // BLOQUEADO hasta tener export real del ERP. Ver DECISIONS.md 2026-06-04.
  erpFields: [],

  compute,
};

/**
 * Calcula la provisión de vacaciones para una fila.
 *
 * @param {Object} row      Fila parseada del Excel (claves = inputFields[].key)
 * @param {string} period   'YYYY-MM' del control, viene del wizard
 * @param {Object|null} prevRow  Fila del mismo empleado en la sesión final del mes anterior
 * @returns {Object} resultado calculado + cruces + flags
 */
export function compute(row, period, prevRow = null) {
  const anioPeriod  = Number(period.slice(0, 4));
  const mesPeriod   = Number(period.slice(5, 7));
  const fechaCorte  = ultimoDiaMes(period);
  const fecAlta     = parseFecha(row.fec_alta_empleado);

  // 1) Días devengados brutos.
  //
  // Regla LCT (Art. 153) según H&A: el prorrateo 1/20 aplica únicamente cuando
  // el empleado ingresó EN EL MISMO AÑO DEL RUN y a partir del 02/07. Casos:
  //   - año(alta) < año(run)                       → proporcional al mes (vieja, ya cumplió ≥6 meses).
  //   - año(alta) = año(run) y alta <  02/07/<año> → proporcional al mes (entró antes del corte).
  //   - año(alta) = año(run) y alta >= 02/07/<año> → 1/20 (no llega a 6 meses al cierre).
  //   - año(alta) > año(run)                       → proporcional al mes (alta futura, no debería estar
  //                                                  en el reporte; lo manejamos sin romper).
  const fechaLimiteProrrateo = new Date(Date.UTC(
    anioPeriod, LIMITE_PRORRATEO_MES - 1, LIMITE_PRORRATEO_DIA,
  ));
  const altaEsteAnio  = fecAlta.getUTCFullYear() === anioPeriod;
  const altaPostJulio = fecAlta.getTime() >= fechaLimiteProrrateo.getTime();
  const aplicaProrrateo = altaEsteAnio && altaPostJulio;

  let devBrutosRaw;
  if (aplicaProrrateo) {
    const diasTrab = diasCorridos(fecAlta, fechaCorte);
    devBrutosRaw = diasTrab / DIVISOR_DIAS_TRABAJADOS;
  } else {
    devBrutosRaw = (Number(row.dias_teoricos) * mesPeriod) / 12;
  }

  // 2) Descuento de gozados — primero contra dias_ant
  const diasGozados      = Number(row.dias_gozados) || 0;
  const diasAnt          = Number(row.dias_ant)     || 0;
  const gozadoContraAnt  = Math.min(diasGozados, diasAnt);
  const saldoAntEfectivo = diasAnt - gozadoContraAnt;
  const gozadoContraDev  = diasGozados - gozadoContraAnt;
  const devEfectivosRaw  = Math.max(0, devBrutosRaw - gozadoContraDev);

  // 3) Valuación — usamos el valor de día sin redondear para no perder centavos
  const baseCalc       = Number(row.base_calculo) || 0;
  const valorDiaRaw    = baseCalc / DIVISOR_DIA_VACACIONES;
  const provisionDev   = redondear(valorDiaRaw * devEfectivosRaw);
  const provisionAntCalc = redondear(valorDiaRaw * saldoAntEfectivo);

  // 4) Cruces — calculado vs reportado
  const devEfectivos = redondear(devEfectivosRaw);
  const diasDevengadosErp = Number(row.dias_devengados) || 0;
  const difDev = redondear(devEfectivos - diasDevengadosErp);

  // Traducción de la diferencia de días a pesos:
  // qué hubiera provisionado el ERP si aplicara nuestra base y valor día.
  const provisionDevErp     = redondear(valorDiaRaw * diasDevengadosErp);
  const difProvisionDev     = redondear(provisionDev - provisionDevErp);

  // El cruce temporal requiere la fila del mes anterior, finalizada.
  // Sin sesión previa, marcamos "no cruzado".
  const provisionAntReportada = Number(row.provision_ant) || 0;
  const difProvAnt = prevRow
    ? redondear((Number(prevRow.provisionFinal) || 0) - provisionAntReportada)
    : null;

  // 5) Flags
  const flags = [];
  const tipo = Number(row.tipo);
  if (tipo !== 1) {
    flags.push({ level: 'info', code: 'tipo_distinto', msg: `tipo=${row.tipo}` });
  }
  const teoricos = Number(row.dias_teoricos) || 0;
  if (teoricos > 0 && diasAnt > 0) {
    const pct = Math.round((diasAnt / teoricos) * 100);
    const baseMsg = `Saldo ${diasAnt}d = ${pct}% de los ${teoricos}d teóricos`;
    if (diasAnt > 3 * teoricos) {
      flags.push({ level: 'critical', code: 'dias_ant_excede_3x', msg: `${baseMsg} (>3× del año)` });
    } else if (diasAnt > 2 * teoricos) {
      flags.push({ level: 'alert',    code: 'dias_ant_excede_2x', msg: `${baseMsg} (>2× del año)` });
    } else if (diasAnt > teoricos) {
      flags.push({ level: 'warning',  code: 'dias_ant_excede_1x', msg: `${baseMsg} (>1 año)` });
    }
  }

  return {
    employeeId: row.id_empleado,
    devBrutos:        redondear(devBrutosRaw),
    gozadoContraAnt,
    saldoAntEfectivo,
    gozadoContraDev,
    devEfectivos,
    valorDia:         redondear(valorDiaRaw),
    provisionDev,
    provisionDevErp,
    provisionAntCalc,
    provisionFinal:   redondear(provisionDev + provisionAntCalc),
    difDev,
    difProvisionDev,
    difProvAnt,
    flags,
    aplicaProrrateo,
    fechaCorte:       isoFromDate(fechaCorte),
    fechaLimiteProrrateo: isoFromDate(fechaLimiteProrrateo),
  };
}

function isoFromDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ── Helpers de fecha ──────────────────────────────────────────────────────────

/**
 * Parsea un valor del Excel a Date UTC.
 * Acepta: Date, número (timestamp), string 'YYYY-MM-DD' o 'YYYY-MM-DD HH:mm:ss.SSS'.
 */
export function parseFecha(value) {
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (value === null || value === undefined) return null;
  const s = String(value).slice(0, 10);
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Devuelve el último día del mes del período 'YYYY-MM' como Date UTC. */
export function ultimoDiaMes(period) {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0));  // día 0 del mes siguiente = último día del mes actual
}

/** Días corridos entre dos fechas, inclusivo de los dos extremos. */
export function diasCorridos(fecDesde, fecHasta) {
  const ms = fecHasta.getTime() - fecDesde.getTime();
  return Math.round(ms / 86400000) + 1;
}
