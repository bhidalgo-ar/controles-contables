// reporteVacaciones.js — Parser del Excel "reporte_vacaciones"
//
// El reporte de Meta4 (export del ERP) cumple la doble función de:
//   - input del cálculo: trae base, dias_teoricos, fec_alta, etc.
//   - referencia del ERP: trae dias_devengados y provision_ant tal como los asentó Meta4.
//
// Por eso un solo parser cubre las dos cosas. El cruce calculado-vs-ERP queda dentro de
// compute() como difDev/difProvAnt.
//
// Decisión asumida (revisar si llega un Excel real con formato diferente):
//   - La primera hoja del workbook es la que contiene los datos.
//   - Los headers de las columnas coinciden literalmente con las keys de inputFields[].
//     Si vinieran distintas, el wizard de mapeo (bloque 8) las re-mapea antes de llamar acá.

import { provisionVacaciones } from '../controls/provisionVacaciones.js';

/* global XLSX */

/**
 * Parsea un File del browser usando SheetJS.
 * Devuelve filas normalizadas + diagnóstico.
 *
 * @param {File} file - desde un <input type="file">
 * @param {Object} controlDef - definición del control (default: provisionVacaciones)
 * @returns {Promise<{rows, errors, warnings, sheetName, totalRows, headerFingerprint}>}
 */
export async function parseFile(file, controlDef = provisionVacaciones) {
  if (typeof XLSX === 'undefined') {
    throw new Error('SheetJS (XLSX) no está disponible. Verificá la conexión a internet.');
  }
  const buffer = await fileToArrayBuffer(file);
  const wb = XLSX.read(buffer, { cellDates: true, type: 'array' });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];

  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: null, raw: true });
  const headerArray = extractHeaderArray(sheet);
  const fingerprint = headerFingerprint(headerArray);

  const { rows, errors, warnings } = normalizeRows(rawRows, controlDef);

  return {
    rows,
    errors,
    warnings,
    sheetName,
    totalRows: rawRows.length,
    headerFingerprint: fingerprint,
  };
}

/**
 * Normaliza un array de filas crudas (ya leído del Excel) según la definición del control.
 * Aislado de SheetJS para que se pueda testear con Node sin instalar nada.
 *
 * @returns {{rows: Object[], errors: Object[], warnings: Object[]}}
 *   rows[i] tiene las keys de controlDef.inputFields[].key con tipos coercionados.
 *   errors[]   = problemas que excluyen la fila del cálculo.
 *   warnings[] = problemas no bloqueantes (la fila igual entra al cálculo).
 */
export function normalizeRows(rawRows, controlDef = provisionVacaciones) {
  const rows = [];
  const errors = [];
  const warnings = [];
  const fields = controlDef.inputFields;

  rawRows.forEach((raw, idx) => {
    const excelRow = idx + 2;  // fila 1 son los headers
    const norm = {};
    let bloquear = false;

    for (const f of fields) {
      const v = raw[f.key];

      // Vacíos
      if (v === null || v === undefined || v === '') {
        if (f.required) {
          errors.push({ row: excelRow, field: f.key, msg: `"${f.label}" vacío` });
          bloquear = true;
        }
        norm[f.key] = f.type === 'number' ? 0 : null;
        continue;
      }

      // Coerción por tipo
      switch (f.type) {
        case 'string': {
          norm[f.key] = String(v).trim();
          break;
        }
        case 'number': {
          const n = coerceToNumber(v);
          if (n === null) {
            errors.push({ row: excelRow, field: f.key, msg: `"${f.label}" no es número: ${stringifyShort(v)}` });
            bloquear = true;
          }
          norm[f.key] = n ?? 0;
          break;
        }
        case 'date': {
          const iso = coerceToDateString(v);
          if (iso === null) {
            const target = f.required ? errors : warnings;
            target.push({ row: excelRow, field: f.key, msg: `"${f.label}" no es fecha válida: ${stringifyShort(v)}` });
            if (f.required) bloquear = true;
          }
          norm[f.key] = iso;
          break;
        }
        default:
          norm[f.key] = v;
      }
    }

    if (!bloquear) rows.push(norm);
  });

  return { rows, errors, warnings };
}

/**
 * Convierte cualquier representación de fecha a 'YYYY-MM-DD'.
 * Acepta Date, número (timestamp ms o Excel serial), string ISO o 'DD/MM/YYYY'.
 */
export function coerceToDateString(value) {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : isoFromDate(value);
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    // Heurística: > 1e10 = timestamp ms; entre 0 y ~100000 = Excel serial (días desde 1899-12-30).
    if (value > 1e10) return isoFromDate(new Date(value));
    if (value > 0 && value < 100000) {
      const ms = (value - 25569) * 86400 * 1000;
      return isoFromDate(new Date(ms));
    }
    return null;
  }

  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [d, m, y] = s.split('/');
    return `${y}-${m}-${d}`;
  }
  return null;
}

/**
 * Coerciona a número JS. null si no es interpretable.
 * Heurística argentina vs anglo:
 *   - Si el string contiene coma → los puntos son separadores de miles ("1.234,56" → 1234.56).
 *   - Si no contiene coma → el punto es decimal ("14.58" → 14.58).
 * Asume que Meta4 exporta números nativos en Excel; este parseo de string es
 * por si algún caso borde llega como texto.
 */
export function coerceToNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined || value === '') return null;
  let s = String(value).trim();
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/** Fingerprint de los headers para indexar mapeos guardados (uso en bloque 8). */
export function headerFingerprint(headerArray) {
  return headerArray
    .map(h => String(h ?? '').trim().toLowerCase())
    .filter(Boolean)
    .join('|');
}

// ── Helpers internos ──────────────────────────────────────────────────────────

function fileToArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload  = () => resolve(r.result);
    r.onerror = () => reject(new Error(`No se pudo leer "${file.name}"`));
    r.readAsArrayBuffer(file);
  });
}

/** Lee los headers (primera fila) desde un sheet de SheetJS. */
function extractHeaderArray(sheet) {
  /* global XLSX */
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
  return Array.isArray(aoa[0]) ? aoa[0] : [];
}

function isoFromDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function stringifyShort(v) {
  const s = String(v);
  return s.length > 40 ? `${s.slice(0, 40)}…` : s;
}
