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

import { redondear } from '../utils/currency.js';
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
  // difProvisionDev tiene ruido de redondeo del ERP (reporta días con 2 decimales).
  // No es 0 estricto: 81.200 × (14.5833... − 14.58) ≈ 271. Tolerancia $500 conservadora.
  assert.ok(Math.abs(r.difProvisionDev) < 500, `difProvisionDev=${r.difProvisionDev} debería ser ruido`);
  assert.equal(r.aplicaProrrateo, false);
});

test('difProvisionDev traduce diferencia de días a pesos cuando hay discrepancia', () => {
  // Caso construido: nuestro cálculo da menos días que el ERP → menos provisión.
  // Base 6.000.000, ERP reporta 14.58 días, nosotros calculamos 7.58 → diff -7 días → -1.680.000.
  const row = {
    id_empleado:       '1195',
    fec_alta_empleado: '2026-04-15',       // post 02/07/2026? NO, 15-abril es ANTES. Voy a usar fec_alta dentro del año.
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      6_000_000,
    dias_teoricos:     14,
    dias_devengados:   14.58,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     0,
  };
  // Con alta abril 2026, vieja vs 02/07/2026 → fórmula proporcional: 14*5/12 = 5.83
  const r = compute(row, '2026-05');
  assert.equal(r.devEfectivos, 5.83);
  assert.equal(r.difDev, -8.75);
  // provisionDev = 240000 × (14×5/12) = 1.400.000 ; provisionDevErp = 240000 × 14.58 = 3.499.200
  // difProvisionDev = 1.400.000 − 3.499.200 = −2.099.200
  assert.equal(r.provisionDev, 1_400_000);
  assert.equal(r.provisionDevErp, 3_499_200);
  assert.equal(r.difProvisionDev, -2_099_200);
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
  assert.equal(r.aplicaProrrateo, true);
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

test('Flag warning: dias_ant=40 con teóricos=35 → 114%', () => {
  const row = baseRow({ dias_teoricos: 35, dias_ant: 40 });
  const r = compute(row, '2026-05');
  const f = r.flags.find(x => x.code?.startsWith('dias_ant'));
  assert.equal(f.level, 'warning');
  assert.match(f.msg, /114%/);
});

test('Flag alert: dias_ant=80 con teóricos=35 → 229%', () => {
  const row = baseRow({ dias_teoricos: 35, dias_ant: 80 });
  const r = compute(row, '2026-05');
  const f = r.flags.find(x => x.code?.startsWith('dias_ant'));
  assert.equal(f.level, 'alert');
  assert.match(f.msg, /229%/);
});

test('Flag critical: dias_ant=110 con teóricos=35 → 314%', () => {
  const row = baseRow({ dias_teoricos: 35, dias_ant: 110 });
  const r = compute(row, '2026-05');
  const f = r.flags.find(x => x.code?.startsWith('dias_ant'));
  assert.equal(f.level, 'critical');
  assert.match(f.msg, /314%/);
});

// ── Caso 10: Flag por tipo ≠ 1 ───────────────────────────────────────────────

test('Flag info cuando tipo distinto de 1', () => {
  const row = baseRow({ tipo: 2 });
  const r = compute(row, '2026-05');
  const f = r.flags.find(x => x.code === 'tipo_distinto');
  assert.ok(f, 'debería emitir flag de tipo_distinto');
  assert.equal(f.level, 'info');
});

// ── Casos de bordes de la regla del 02/07 ────────────────────────────────────

test('Borde: alta 2026-07-02 EXACTO con period 2026-12 → aplica prorrateo (>=02/07)', () => {
  const row = baseRow({
    fec_alta_empleado: '2026-07-02',
    dias_teoricos:     14,
    dias_devengados:   0,    // no importa para este test
  });
  const r = compute(row, '2026-12');
  assert.equal(r.aplicaProrrateo, true);
});

test('Borde: alta 2026-07-01 (un día antes) → NO aplica prorrateo (proporcional al mes)', () => {
  const row = baseRow({
    fec_alta_empleado: '2026-07-01',
    dias_teoricos:     14,
  });
  const r = compute(row, '2026-12');
  assert.equal(r.aplicaProrrateo, false);
  // devBrutos = 14 × 12/12 = 14
  assert.equal(r.devBrutos, 14);
});

test('Año anterior post-julio: alta 2025-08-15 con run 2026-05 → NO aplica prorrateo', () => {
  // Aunque la fecha es "después del 02/07", el año del alta (2025) es anterior al año
  // del run (2026), entonces NO aplica 1/20. Aplica proporcional al mes.
  const row = baseRow({
    fec_alta_empleado: '2025-08-15',
    dias_teoricos:     14,
  });
  const r = compute(row, '2026-05');
  assert.equal(r.aplicaProrrateo, false);
  assert.equal(r.devBrutos, redondear(14 * 5 / 12));
});

test('Año posterior: alta 2027-03-15 con run 2026-05 → NO aplica prorrateo', () => {
  // Caso teórico de alta futura. No debería estar en el reporte, pero por las dudas
  // que no aplique 1/20 (que daría días corridos negativos).
  const row = baseRow({
    fec_alta_empleado: '2027-03-15',
    dias_teoricos:     14,
  });
  const r = compute(row, '2026-05');
  assert.equal(r.aplicaProrrateo, false);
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
