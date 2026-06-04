// controlRunner.test.js — Tests de la orquestación motor + crossTemporal.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runControl } from './controlRunner.js';
import { indexPrevByEmployeeId } from './crossTemporal.js';
import { provisionVacaciones } from '../controls/provisionVacaciones.js';

// ── crossTemporal ────────────────────────────────────────────────────────────

test('indexPrevByEmployeeId acepta formato controlRunner {input, result}', () => {
  const idx = indexPrevByEmployeeId([
    { input: { id_empleado: '0826' }, result: { provisionFinal: 1000 } },
    { input: { id_empleado: '0870' }, result: { provisionFinal: 2000 } },
  ]);
  assert.equal(idx.get('0826').provisionFinal, 1000);
  assert.equal(idx.get('0870').provisionFinal, 2000);
});

test('indexPrevByEmployeeId acepta formato compute() {employeeId, provisionFinal}', () => {
  const idx = indexPrevByEmployeeId([
    { employeeId: '0826', provisionFinal: 1000 },
  ]);
  assert.equal(idx.get('0826').provisionFinal, 1000);
});

test('indexPrevByEmployeeId devuelve Map vacío si prevRows no es array', () => {
  assert.equal(indexPrevByEmployeeId(null).size, 0);
  assert.equal(indexPrevByEmployeeId(undefined).size, 0);
});

// ── runControl: caso happy path ──────────────────────────────────────────────

test('runControl procesa una fila tipo Excel real y devuelve summary correcto', () => {
  const parsedRows = [{
    id_empleado:       '0826',
    fec_alta_empleado: '1977-01-20',
    fec_pago:          '2026-05-25',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      2030000,
    dias_teoricos:     35,
    dias_devengados:   14.58,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     398222.22,
  }];

  const { rows, summary } = runControl({ period: '2026-05', parsedRows });

  assert.equal(rows.length, 1);
  assert.equal(summary.total, 1);
  assert.equal(summary.controlKey, 'provisionVacaciones');
  assert.equal(summary.diferenciasDev, 0);          // cruza limpio
  assert.equal(summary.sinCrucePrev, 1);            // sin prevRows
  assert.equal(summary.cruzadasProvAnt, 0);
});

// ── runControl: cruce temporal funciona end-to-end ───────────────────────────

test('runControl con prevRows: provision_ant del mes en curso cruza vs provisionFinal del mes anterior', () => {
  const parsedRows = [{
    id_empleado:       '7777',
    fec_alta_empleado: '2010-01-01',
    fec_pago:          '2026-05-25',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      2400000,
    dias_teoricos:     14,
    dias_devengados:   5.83,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     400000,
  }];
  // Sesión previa donde el empleado tenía provisionFinal = 400.000
  const prevRows = [{
    input:  { id_empleado: '7777' },
    result: { provisionFinal: 400000 },
  }];

  const { rows, summary } = runControl({ period: '2026-05', parsedRows, prevRows });

  assert.equal(rows[0].result.difProvAnt, 0);       // 400000 - 400000 = 0
  assert.equal(summary.cruzadasProvAnt, 1);
  assert.equal(summary.diferenciasProvAnt, 0);
  assert.equal(summary.sinCrucePrev, 0);
});

test('runControl con prevRows: detecta diferencia en provision_ant', () => {
  const parsedRows = [{
    id_empleado:       '7777',
    fec_alta_empleado: '2010-01-01',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      2400000,
    dias_teoricos:     14,
    dias_devengados:   5.83,
    dias_ant:          0,
    provision_ant:     350000,  // Meta4 dice 350k…
  }];
  // …pero la sesión anterior cerró con 400k.
  const prevRows = [{
    input:  { id_empleado: '7777' },
    result: { provisionFinal: 400000 },
  }];

  const { rows, summary } = runControl({ period: '2026-05', parsedRows, prevRows });

  assert.equal(rows[0].result.difProvAnt, 50000);
  assert.equal(summary.diferenciasProvAnt, 1);
});

// ── runControl: totales en pesos y top de diferencias ───────────────────────

test('runControl: suma |difProvisionDev| solo de filas con diferencia real', () => {
  const parsedRows = [
    // Fila A: limpia (difDev≈0)
    {
      id_empleado: 'A', fec_alta_empleado: '2010-01-01', fec_imputacion: '2026-05-25',
      tipo: 1, base_calculo: 2_030_000, dias_teoricos: 35,
      dias_devengados: 14.58, dias_gozados: 0, dias_pagados: 0, dias_ant: 0, provision_ant: 0,
    },
    // Fila B: alta intra-año post 02/07 que el ERP NO prorrateó (caso 1195 del Excel real)
    {
      id_empleado: 'B', fec_alta_empleado: '2026-04-15', fec_imputacion: '2026-05-25',
      tipo: 1, base_calculo: 6_000_000, dias_teoricos: 14,
      dias_devengados: 14.58, dias_gozados: 0, dias_pagados: 0, dias_ant: 0, provision_ant: 0,
    },
  ];

  const { summary } = runControl({ period: '2026-05', parsedRows });

  assert.equal(summary.diferenciasDev, 1);            // solo B tiene difDev > tolerancia
  assert.equal(summary.totalPesosDif, 2_099_200);     // |difProvisionDev| de B
  assert.equal(summary.topDiferencias.length, 1);
  assert.equal(summary.topDiferencias[0].employeeId, 'B');
  assert.equal(summary.topDiferencias[0].difProvisionDev, -2_099_200);
});

test('runControl: topDiferencias ordenado por |difProvisionDev| desc, máximo 5', () => {
  const parsedRows = Array.from({ length: 8 }, (_, i) => ({
    id_empleado:       `E${i}`,
    fec_alta_empleado: '2010-01-01',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      1_000_000 * (i + 1),  // bases crecientes
    dias_teoricos:     14,
    dias_devengados:   14.58,                // ERP reporta 14.58 todos
    dias_gozados:      0, dias_pagados: 0, dias_ant: 0, provision_ant: 0,
  }));

  const { summary } = runControl({ period: '2026-05', parsedRows });

  assert.equal(summary.topDiferencias.length, 5);
  // Top debe ser el de base más alta (E7).
  assert.equal(summary.topDiferencias[0].employeeId, 'E7');
  // Y descendente por magnitud.
  for (let i = 1; i < summary.topDiferencias.length; i++) {
    assert.ok(
      Math.abs(summary.topDiferencias[i - 1].difProvisionDev) >=
      Math.abs(summary.topDiferencias[i].difProvisionDev),
      `topDiferencias no ordenado en idx ${i}`,
    );
  }
});

// ── runControl: cuenta flags por nivel ───────────────────────────────────────

test('runControl agrega flags al summary por nivel (warning/alert/critical)', () => {
  const base = {
    fec_alta_empleado: '2010-01-01',
    fec_pago:          '2026-05-25',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      1000000,
    dias_teoricos:     35,
    dias_devengados:   14.58,
    dias_gozados:      0,
    dias_pagados:      0,
    provision_ant:     0,
  };
  const parsedRows = [
    { ...base, id_empleado: 'A', dias_ant: 40  },  // warning  (>35,  ≤70)
    { ...base, id_empleado: 'B', dias_ant: 80  },  // alert    (>70,  ≤105)
    { ...base, id_empleado: 'C', dias_ant: 110 },  // critical (>105)
    { ...base, id_empleado: 'D', dias_ant: 10  },  // sin flag
  ];

  const { summary } = runControl({ period: '2026-05', parsedRows });

  assert.equal(summary.flagsWarning,  1);
  assert.equal(summary.flagsAlert,    1);
  assert.equal(summary.flagsCritical, 1);
  assert.equal(summary.flagsTotal,    3);
});

// ── runControl: errores de invocación ────────────────────────────────────────

test('runControl tira si falta period', () => {
  assert.throws(
    () => runControl({ parsedRows: [] }),
    /period es requerido/,
  );
});

test('runControl tira si parsedRows no es array', () => {
  assert.throws(
    () => runControl({ period: '2026-05', parsedRows: null }),
    /parsedRows debe ser un array/,
  );
});

// ── runControl: usa la definición provisionVacaciones por default ────────────

test('runControl usa provisionVacaciones por default si no se pasa controlDef', () => {
  const parsedRows = [{
    id_empleado:       '0001',
    fec_alta_empleado: '2010-01-01',
    fec_imputacion:    '2026-05-25',
    tipo:              1,
    base_calculo:      1000000,
    dias_teoricos:     14,
    dias_devengados:   5.83,
    dias_gozados:      0,
    dias_pagados:      0,
    dias_ant:          0,
    provision_ant:     0,
  }];
  const { summary } = runControl({ period: '2026-05', parsedRows });
  assert.equal(summary.controlKey, provisionVacaciones.key);
});
