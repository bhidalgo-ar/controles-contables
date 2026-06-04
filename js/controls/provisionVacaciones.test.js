// provisionVacaciones.test.js — Tests de aceptación de la fórmula
//
// Corrida:  node js/controls/provisionVacaciones.test.js
//
// Cubre los casos críticos definidos por Willy (H&A) el 2026-06-04:
//   1-2. Caso histórico del CLAUDE.md (verifica que no rompemos el contrato anterior).
//   3.   Cruce contra Excel real del ERP — legajo 0826 del reporte de mayo 2026.
//   4.   Prorrateo intra-año (alta posterior al 02/07).
//   5.   Descuento de días gozados — primero contra dias_ant.
//   6.   Descuento cuando gozados superan dias_ant.
//   7-9. Flags por dias_ant (warning / alert / critical).
//   10.  Flag por tipo distinto de 1.
//   11.  Helper diasCorridos — verifica conteo inclusivo.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  compute,
  diasCorridos,
  parseFecha,
  ultimoDiaMes,
} from './provisionVacaciones.js';

// ── Caso 1-2: CLAUDE.md ───────────────────────────────────────────────────────

test('CLAUDE.md mes=5 — base 10M, teóricos 14 → provisión 2.333.333,33', () => {
  const row = {
    id_empleado:       '9999',
    fec_alta_empleado: '2010-01-01',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      10_000_000,
    dias_teoricos:     14,
    dias_devengados:   5.83,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     0,
  };
  const r = compute(row, '2026-05');
  assert.equal(r.provisionDev, 2_333_333.33);
});

test('CLAUDE.md mes=4 — base 10M, teóricos 14 → provisión 1.866.666,67', () => {
  const row = {
    id_empleado:       '9999',
    fec_alta_empleado: '2010-01-01',
    fec_imputacion:    '2026-04-25',
    tipo:              1,
    base_calculo:      10_000_000,
    dias_teoricos:     14,
    dias_devengados:   4.67,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     0,
  };
  const r = compute(row, '2026-04');
  assert.equal(r.provisionDev, 1_866_666.67);
});

// ── Caso 3: Excel real del ERP (legajo 0826, reporte mayo 2026) ──────────────

test('Excel real legajo 0826 — devEfectivos coincide con ERP (14.58)', () => {
  const row = {
    id_empleado:       '0826',
    fec_alta_empleado: '1977-01-20',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      2_030_000,
    dias_teoricos:     35,
    dias_devengados:   14.58,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     398_222.22,
  };
  const r = compute(row, '2026-05');
  assert.equal(r.devEfectivos, 14.58);
  assert.equal(r.difDev, 0);
});

// ── Caso 4: Alta posterior al 02/07 → prorrateo 1/20 ─────────────────────────

test('Alta 2026-10-03, period=2026-12 → 90 días corridos / 20 = 4.5 dev', () => {
  const row = {
    id_empleado:       '5555',
    fec_alta_empleado: '2026-10-03',
    fec_imputacion:    '2026-12-25',
    tipo:              1,
    base_calculo:      6_000_000,
    dias_teoricos:     14,
    dias_devengados:   4.5,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     0,
  };
  const r = compute(row, '2026-12');
  assert.equal(r.devEfectivos, 4.5);
  assert.equal(r.valorDia, 240_000);
  assert.equal(r.provisionDev, 1_080_000);
});

// ── Caso 5: Gozados primero contra dias_ant ──────────────────────────────────

test('Gozados (10) ≤ dias_ant (14) → todo se descuenta del saldo anterior, devengado intacto', () => {
  const row = {
    id_empleado:       '7777',
    fec_alta_empleado: '2010-01-01',
    fec_imputacion:    '2026-12-25',
    tipo:              1,
    base_calculo:      6_000_000,
    dias_teoricos:     35,
    dias_devengados:   35,
    dias_gozados:      10,
    dias_pagados:      0,
    dias_ant:          14,
    provision_ant:     0,
  };
  const r = compute(row, '2026-12');
  assert.equal(r.gozadoContraAnt,  10);
  assert.equal(r.saldoAntEfectivo,  4);
  assert.equal(r.gozadoContraDev,   0);
  assert.equal(r.devEfectivos,     35);
  assert.equal(r.provisionDev,       8_400_000);
  assert.equal(r.provisionAntCalc,     960_000);
});

// ── Caso 6: Gozados superan dias_ant → remanente sale del devengado ──────────

test('Gozados (12) > dias_ant (5) → saldo anterior se agota, 7 días salen del devengado', () => {
  const row = {
    id_empleado:       '8888',
    fec_alta_empleado: '2010-01-01',
    fec_imputacion:    '2026-12-25',
    tipo:              1,
    base_calculo:      6_000_000,
    dias_teoricos:     35,
    dias_devengados:   28,
    dias_gozados:      12,
    dias_pagados:      0,
    dias_ant:          5,
    provision_ant:     0,
  };
  const r = compute(row, '2026-12');
  assert.equal(r.gozadoContraAnt,  5);
  assert.equal(r.saldoAntEfectivo, 0);
  assert.equal(r.gozadoContraDev,  7);
  assert.equal(r.devEfectivos,    28);
  assert.equal(r.provisionDev,     6_720_000);
  assert.equal(r.provisionAntCalc,         0);
});

// ── Casos 7-9: Flags por dias_ant ────────────────────────────────────────────

test('Flag warning: dias_ant=40 con teóricos=35 (>1× y ≤2×)', () => {
  const row = baseRow({ dias_teoricos: 35, dias_ant: 40 });
  const r = compute(row, '2026-05');
  const f = r.flags.find(x => x.code?.startsWith('dias_ant'));
  assert.equal(f.level, 'warning');
});

test('Flag alert: dias_ant=80 con teóricos=35 (>2× y ≤3×)', () => {
  const row = baseRow({ dias_teoricos: 35, dias_ant: 80 });
  const r = compute(row, '2026-05');
  const f = r.flags.find(x => x.code?.startsWith('dias_ant'));
  assert.equal(f.level, 'alert');
});

test('Flag critical: dias_ant=110 con teóricos=35 (>3×)', () => {
  const row = baseRow({ dias_teoricos: 35, dias_ant: 110 });
  const r = compute(row, '2026-05');
  const f = r.flags.find(x => x.code?.startsWith('dias_ant'));
  assert.equal(f.level, 'critical');
});

// ── Caso 10: Flag por tipo ≠ 1 ───────────────────────────────────────────────

test('Flag info cuando tipo distinto de 1', () => {
  const row = baseRow({ tipo: 2 });
  const r = compute(row, '2026-05');
  const f = r.flags.find(x => x.code === 'tipo_distinto');
  assert.ok(f, 'debería emitir flag de tipo_distinto');
  assert.equal(f.level, 'info');
});

// ── Caso 11: Helper diasCorridos ─────────────────────────────────────────────

test('diasCorridos inclusivo: 2026-10-03 → 2026-12-31 = 90', () => {
  const desde = parseFecha('2026-10-03');
  const hasta = ultimoDiaMes('2026-12');
  assert.equal(diasCorridos(desde, hasta), 90);
});

test('diasCorridos: mismo día = 1', () => {
  const d = parseFecha('2026-05-15');
  assert.equal(diasCorridos(d, d), 1);
});

// ── Helper para tests ────────────────────────────────────────────────────────

function baseRow(override = {}) {
  return {
    id_empleado:       '0001',
    fec_alta_empleado: '2010-01-01',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      2_030_000,
    dias_teoricos:     35,
    dias_devengados:   14.58,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     0,
    ...override,
  };
}
