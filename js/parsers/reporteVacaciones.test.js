// reporteVacaciones.test.js — Tests del parser (normalización y coerción)
//
// No testea la parte SheetJS (parseFile) porque XLSX es CDN browser-only.
// Eso se valida en navegador subiendo el reporte real desde la UI mínima.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  normalizeRows,
  coerceToDateString,
  coerceToNumber,
  headerFingerprint,
} from './reporteVacaciones.js';
import { provisionVacaciones } from '../controls/provisionVacaciones.js';

// ── normalizeRows: feliz path con datos tipo Excel real ──────────────────────

test('normalizeRows acepta legajo 0826 del reporte real y mantiene id como string', () => {
  const raw = [{
    id_empleado:       '0826',
    fec_alta_empleado: '1977-01-20 00:00:00.000',
    fec_pago:          '2026-05-25 00:00:00.000',
    fec_imputacion:    '2026-05-25 00:00:00.000',
    tipo:              1,
    base_calculo:      2030000,
    dias_teoricos:     35,
    dias_devengados:   14.58,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     398222.22,
  }];
  const { rows, errors } = normalizeRows(raw, provisionVacaciones);
  assert.equal(rows.length, 1);
  assert.equal(errors.length, 0);
  assert.equal(rows[0].id_empleado, '0826');
  assert.equal(rows[0].fec_alta_empleado, '1977-01-20');
  assert.equal(rows[0].dias_devengados, 14.58);
  assert.equal(rows[0].provision_ant, 398222.22);
});

test('normalizeRows trim y string para legajo', () => {
  const raw = [validRow({ id_empleado: '  0826  ' })];
  const { rows } = normalizeRows(raw, provisionVacaciones);
  assert.equal(rows[0].id_empleado, '0826');
});

// ── normalizeRows: errores y warnings ────────────────────────────────────────

test('normalizeRows bloquea fila con campo required vacío', () => {
  const raw = [validRow({ id_empleado: null })];
  const { rows, errors } = normalizeRows(raw, provisionVacaciones);
  assert.equal(rows.length, 0);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].field, 'id_empleado');
  assert.equal(errors[0].row, 2);
});

test('normalizeRows bloquea fila con base_calculo no numérica', () => {
  const raw = [validRow({ base_calculo: 'hola' })];
  const { rows, errors } = normalizeRows(raw, provisionVacaciones);
  assert.equal(rows.length, 0);
  assert.equal(errors[0].field, 'base_calculo');
});

test('normalizeRows acepta opcionales vacíos como 0 (dias_gozados, dias_pagados, dias_ant)', () => {
  const raw = [validRow({ dias_gozados: null, dias_pagados: null, dias_ant: null })];
  const { rows, errors } = normalizeRows(raw, provisionVacaciones);
  assert.equal(errors.length, 0);
  assert.equal(rows[0].dias_gozados, 0);
  assert.equal(rows[0].dias_pagados, 0);
  assert.equal(rows[0].dias_ant, 0);
});

test('normalizeRows reporta el número de fila Excel (idx 0 = fila 2)', () => {
  const raw = [
    validRow(),
    validRow({ id_empleado: null }),
    validRow(),
  ];
  const { rows, errors } = normalizeRows(raw, provisionVacaciones);
  assert.equal(rows.length, 2);
  assert.equal(errors[0].row, 3);
});

// ── coerceToDateString ───────────────────────────────────────────────────────

test('coerceToDateString: Date object → ISO', () => {
  const d = new Date(Date.UTC(2026, 4, 25));
  assert.equal(coerceToDateString(d), '2026-05-25');
});

test('coerceToDateString: string ISO con hora → ISO sin hora', () => {
  assert.equal(coerceToDateString('1977-01-20 00:00:00.000'), '1977-01-20');
});

test('coerceToDateString: DD/MM/YYYY → ISO', () => {
  assert.equal(coerceToDateString('25/05/2026'), '2026-05-25');
});

test('coerceToDateString: Excel serial (días desde 1899-12-30) → ISO', () => {
  // Excel serial 46167 = 2026-05-25
  assert.equal(coerceToDateString(46167), '2026-05-25');
});

test('coerceToDateString: timestamp ms → ISO', () => {
  const ms = Date.UTC(2026, 4, 25);
  assert.equal(coerceToDateString(ms), '2026-05-25');
});

test('coerceToDateString: garbage → null', () => {
  assert.equal(coerceToDateString('no es fecha'), null);
  assert.equal(coerceToDateString(null), null);
  assert.equal(coerceToDateString(''), null);
});

// ── coerceToNumber ───────────────────────────────────────────────────────────

test('coerceToNumber: number → number', () => {
  assert.equal(coerceToNumber(14.58), 14.58);
  assert.equal(coerceToNumber(0), 0);
});

test('coerceToNumber: string "14.58" → 14.58 (formato anglo)', () => {
  assert.equal(coerceToNumber('14.58'), 14.58);
});

test('coerceToNumber: string "1.234,56" → 1234.56 (formato argentino)', () => {
  assert.equal(coerceToNumber('1.234,56'), 1234.56);
});

test('coerceToNumber: NaN/Infinity/garbage → null', () => {
  assert.equal(coerceToNumber('hola'), null);
  assert.equal(coerceToNumber(NaN), null);
  assert.equal(coerceToNumber(Infinity), null);
});

// ── headerFingerprint ────────────────────────────────────────────────────────

test('headerFingerprint normaliza case y trim', () => {
  const a = headerFingerprint(['Id_Empleado', '  Base_Calculo  ', 'Tipo']);
  const b = headerFingerprint(['id_empleado', 'base_calculo', 'tipo']);
  assert.equal(a, b);
});

test('headerFingerprint ignora columnas vacías', () => {
  assert.equal(
    headerFingerprint(['a', '', null, 'b']),
    'a|b',
  );
});

// ── Helper ────────────────────────────────────────────────────────────────────

function validRow(override = {}) {
  return {
    id_empleado:       '0001',
    fec_alta_empleado: '2010-01-01',
    fec_pago:          '2026-05-25',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      1000000,
    dias_teoricos:     35,
    dias_devengados:   14.58,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     0,
    ...override,
  };
}
