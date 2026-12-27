// runProvisionVacaciones.js — Dashboard del control Provisión de Vacaciones.
//
// Foco UX (validado con Willy 2026-06-04):
//   1. Lo que importa primero son las DIFERENCIAS DE CÁLCULO en pesos (impacto contable).
//   2. Los "saldos altos" (flags por dias_ant) son informativos, no errores; se muestran en tono suave.
//   3. Top diferencias destacadas arriba del scroll para atacar lo más impactante primero.
//   4. Click en una fila → modal con el cálculo paso a paso.
//   5. Filtros por búsqueda, tipo de problema y magnitud mínima en pesos.
//   6. Sort por columna (click en header).
//   7. Exportar a Excel con dos hojas (Resumen + Resultados completos).

import { parseFile } from '../parsers/reporteVacaciones.js';
import { runControl } from '../engine/controlRunner.js';
import { exportResults } from '../export/toExcel.js';
import { periodOptions, periodToLabel } from '../utils/dates.js';
import { formatAmount } from '../utils/currency.js';
import { showToast } from './toast.js';

const TOL = 0.01;

// ── Estado del módulo (vive mientras el usuario esté en esta pantalla) ───────
const state = {
  clientName: '',
  period:     '',
  parsed:     null,
  rows:       [],
  summary:    null,
  filters: {
    search:        '',
    show:          'todas',       // todas | dif | flags | limpias
    minPesosDif:   0,
    soloProrrateo: false,
  },
  sort: { by: 'difProvisionDev', dir: 'desc' },
};

// ── Render principal ─────────────────────────────────────────────────────────

export function render(container) {
  // Reset state al entrar de nuevo a la pantalla.
  resetState();
  container.innerHTML = renderForm();
  container.querySelector('#js-run-form').addEventListener('submit', e => {
    e.preventDefault();
    procesar(container).catch(err => {
      console.error('[run] Error:', err);
      mostrarError(container, err.message);
    });
  });
}

function renderForm() {
  const periods = periodOptions(13);
  return `
    <div class="page-content">
      <h1 style="margin-bottom:var(--sp-2);">Provisión de Vacaciones</h1>
      <p class="text-muted" style="max-width:62ch;margin-top:0;">
        Cargá el reporte de Meta4 del mes que querés controlar. La herramienta recalcula
        los devengados y la valuación, y los cruza contra los valores reportados por el ERP
        — empleado por empleado.
      </p>

      <form id="js-run-form" style="display:grid;gap:var(--sp-4);max-width:520px;margin-top:var(--sp-5);">
        <label class="form-stack">
          <span class="form-label">Empresa / Cliente</span>
          <input type="text" id="js-client-name" required placeholder="Ej: EMPRESA 1"
                 class="form-input" autocomplete="off">
        </label>

        <label class="form-stack">
          <span class="form-label">Período a controlar</span>
          <select id="js-period" required class="form-input">
            ${periods.map(o => `<option value="${o.value}">${escHtml(o.label)}</option>`).join('')}
          </select>
        </label>

        <label class="form-stack">
          <span class="form-label">Reporte de vacaciones (.xlsx)</span>
          <input type="file" id="js-file" accept=".xlsx,.xls" required class="form-input">
        </label>

        <div>
          <button type="submit" class="btn btn--primary">Procesar</button>
          <a href="#/" class="btn btn--ghost" style="margin-left:var(--sp-2);">Cancelar</a>
        </div>
      </form>

      <div id="js-results" style="margin-top:var(--sp-6);"></div>
    </div>
  `;
}

async function procesar(container) {
  const clientName = container.querySelector('#js-client-name').value.trim();
  const period     = container.querySelector('#js-period').value;
  const file       = container.querySelector('#js-file').files[0];
  const resultsDiv = container.querySelector('#js-results');

  if (!clientName) { showToast('Cargá el nombre de la empresa.', 'warning'); return; }
  if (!file)       { showToast('Cargá el archivo Excel.',         'warning'); return; }

  resultsDiv.innerHTML = `
    <div class="alert alert--info">
      <span class="spinner" style="margin-right:var(--sp-2);"></span>
      Procesando&hellip;
    </div>
  `;

  const t0 = performance.now();
  const parsed = await parseFile(file);
  const { rows, summary } = runControl({ period, parsedRows: parsed.rows });
  const ms = Math.round(performance.now() - t0);

  state.clientName = clientName;
  state.period     = period;
  state.parsed     = { ...parsed, ms };
  state.rows       = rows;
  state.summary    = summary;

  console.log('[run] summary:', summary);
  console.log(`[run] ${parsed.totalRows} leídas, ${rows.length} procesadas en ${ms}ms`);

  resultsDiv.innerHTML = renderDashboard();
  wireDashboard(resultsDiv);
  showToast(`Procesadas ${rows.length} filas en ${ms} ms`, 'success');
}

// ── Dashboard ────────────────────────────────────────────────────────────────

function renderDashboard() {
  const { summary, parsed } = state;

  return `
    ${renderHealth(summary)}

    <div style="display:flex;justify-content:space-between;align-items:center;gap:var(--sp-3);flex-wrap:wrap;margin-bottom:var(--sp-3);">
      <p class="text-muted" style="font-size:var(--text-sm);margin:0;">
        ${parsed.totalRows} filas leídas · ${state.rows.length} procesadas · ${parsed.ms} ms
      </p>
      <button id="js-export" class="btn btn--ghost btn--sm"><span class="ic ic-bajar" aria-hidden="true"></span> Exportar a Excel</button>
    </div>

    ${renderKPIs(summary)}
    ${renderTop(summary)}
    ${renderErrors(parsed)}
    ${renderFilters()}

    <div id="js-table-wrap">${renderTable()}</div>
  `;
}

function renderHealth(summary) {
  const hayDif = summary.diferenciasDev > 0;
  const tono   = hayDif ? 'danger' : 'success';
  const icono  = hayDif ? '<span class="ic ic-aviso" aria-hidden="true"></span>' : '✓';
  const titulo = hayDif
    ? `${summary.diferenciasDev} discrepancia${summary.diferenciasDev === 1 ? '' : 's'} de cálculo a revisar`
    : 'Todos los devengados cruzan limpio contra el ERP';
  const sub = hayDif
    ? `Impacto total estimado: $ ${formatAmount(summary.totalPesosDif)}`
    : `${summary.total} empleados procesados en ${state.period && periodToLabel(state.period)}`;

  return `
    <div style="border-radius:var(--radius-lg);padding:var(--sp-5) var(--sp-6);margin-bottom:var(--sp-4);
                background:var(--color-${tono === 'success' ? 'success' : 'danger'}-bg, var(--color-surface));
                border-left:6px solid var(--color-${tono});">
      <div style="display:flex;align-items:center;gap:var(--sp-3);">
        <div style="font-size:2em;line-height:1;color:var(--color-${tono});">${icono}</div>
        <div>
          <h2 style="margin:0;font-size:var(--text-lg);color:var(--color-${tono});">${escHtml(titulo)}</h2>
          <p style="margin:var(--sp-1) 0 0;color:var(--color-text-muted);font-size:var(--text-sm);">
            ${escHtml(state.clientName)} · ${escHtml(periodToLabel(state.period))} — ${escHtml(sub)}
          </p>
        </div>
      </div>
    </div>
  `;
}

function renderKPIs(summary) {
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(170px, 1fr));gap:var(--sp-3);margin-bottom:var(--sp-5);">
      ${kpi('Empleados', summary.total, 'neutral')}
      ${kpi('Dif. de cálculo', summary.diferenciasDev,
            summary.diferenciasDev > 0 ? 'danger' : 'success',
            'Filas donde el devengado calculado difiere del ERP por más de 0,01 día.')}
      ${kpi('Impacto $', '$\u00a0' + formatAmount(summary.totalPesosDif),
            summary.totalPesosDif > 0 ? 'danger' : 'success',
            'Suma del valor absoluto de las diferencias de provisión devengada en pesos.')}
      ${kpi('Dif. prov. ant.',
            `${summary.diferenciasProvAnt} / ${summary.cruzadasProvAnt}`,
            summary.diferenciasProvAnt > 0 ? 'warning' : 'neutral',
            `${summary.sinCrucePrev} sin cruce previo (primera corrida).`)}
      ${kpi('Saldos altos', summary.flagsTotal, 'neutral',
            'Informativo. Empleados con dias_ant > teóricos del año.')}
      ${kpi('Provisión total', '$\u00a0' + formatAmount(summary.provisionTotal), 'primary')}
    </div>
  `;
}

function kpi(label, value, tone = 'neutral', tooltip = '') {
  const tones = {
    neutral:  { bg: 'var(--color-surface)',    fg: 'var(--color-text)' },
    primary:  { bg: 'var(--color-surface)',    fg: 'var(--color-primary)' },
    success:  { bg: 'var(--color-surface)',    fg: 'var(--color-success)' },
    warning:  { bg: 'var(--color-surface)',    fg: 'var(--color-warning)' },
    danger:   { bg: 'var(--color-surface)',    fg: 'var(--color-danger)' },
  };
  const t = tones[tone] || tones.neutral;
  return `
    <div title="${escHtml(tooltip)}"
         style="padding:var(--sp-3) var(--sp-4);border:1px solid var(--color-border);
                border-radius:var(--radius-md);background:${t.bg};">
      <div style="font-size:var(--text-xs);color:var(--color-text-muted);">${escHtml(label)}</div>
      <div style="font-size:var(--text-xl);font-weight:600;color:${t.fg};margin-top:var(--sp-1);">
        ${escHtml(String(value))}
      </div>
    </div>
  `;
}

function renderTop(summary) {
  if (!summary.topDiferencias || summary.topDiferencias.length === 0) return '';
  return `
    <div style="margin-bottom:var(--sp-5);padding:var(--sp-4);border:1px solid var(--color-danger);
                border-radius:var(--radius-md);background:var(--color-danger-bg, var(--color-surface));">
      <h3 style="margin:0 0 var(--sp-3);color:var(--color-danger);font-size:var(--text-base);">
        Las ${summary.topDiferencias.length} mayores diferencias
      </h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));gap:var(--sp-2);">
        ${summary.topDiferencias.map(t => `
          <button type="button" data-employee-id="${escHtml(t.employeeId)}"
                  class="js-open-detail"
                  style="text-align:left;padding:var(--sp-2) var(--sp-3);background:var(--color-surface);
                         border:1px solid var(--color-border);border-radius:var(--radius-sm);cursor:pointer;">
            <div style="font-variant-numeric:tabular-nums;font-weight:600;">Legajo ${escHtml(t.employeeId)}</div>
            <div style="color:var(--color-danger);font-weight:600;">
              ${t.difProvisionDev > 0 ? '+' : ''}${pesos(t.difProvisionDev)}
            </div>
            <div style="font-size:var(--text-xs);color:var(--color-text-muted);">
              ${t.difDev > 0 ? '+' : ''}${formatAmount(t.difDev)} días
            </div>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

function renderErrors(parsed) {
  if (!parsed.errors || parsed.errors.length === 0) return '';
  return `
    <details style="margin-bottom:var(--sp-4);">
      <summary style="cursor:pointer;color:var(--color-danger);">
        ${parsed.errors.length} filas excluidas por errores de parseo
      </summary>
      <ul style="margin-top:var(--sp-2);">
        ${parsed.errors.slice(0, 50).map(e => `
          <li>Fila ${e.row}: ${escHtml(e.msg)}</li>
        `).join('')}
        ${parsed.errors.length > 50 ? `<li><em>(y ${parsed.errors.length - 50} más)</em></li>` : ''}
      </ul>
    </details>
  `;
}

function renderFilters() {
  const { filters } = state;
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:var(--sp-3);
                padding:var(--sp-3) var(--sp-4);background:var(--color-surface);
                border:1px solid var(--color-border);border-radius:var(--radius-md);margin-bottom:var(--sp-3);">
      <label class="form-stack">
        <span class="form-label">Buscar legajo</span>
        <input type="text" id="js-f-search" class="form-input" placeholder="Ej: 0826, 11*"
               value="${escHtml(filters.search)}">
      </label>
      <label class="form-stack">
        <span class="form-label">Mostrar</span>
        <select id="js-f-show" class="form-input">
          <option value="todas"   ${filters.show === 'todas'   ? 'selected' : ''}>Todas las filas</option>
          <option value="dif"     ${filters.show === 'dif'     ? 'selected' : ''}>Solo diferencias de cálculo</option>
          <option value="flags"   ${filters.show === 'flags'   ? 'selected' : ''}>Solo con flags</option>
          <option value="limpias" ${filters.show === 'limpias' ? 'selected' : ''}>Solo limpias</option>
        </select>
      </label>
      <label class="form-stack">
        <span class="form-label">Dif. mínima ($)</span>
        <input type="number" id="js-f-min" class="form-input" min="0" step="1000"
               placeholder="0" value="${filters.minPesosDif || ''}">
      </label>
      <label class="form-stack" style="justify-content:flex-end;">
        <span class="form-label">&nbsp;</span>
        <label style="display:flex;align-items:center;gap:var(--sp-2);cursor:pointer;">
          <input type="checkbox" id="js-f-prorrateo" ${filters.soloProrrateo ? 'checked' : ''}>
          <span>Solo con prorrateo 1/20</span>
        </label>
      </label>
    </div>
  `;
}

function renderTable() {
  const filas = applyFiltersAndSort();
  if (filas.length === 0) {
    return `<div class="alert alert--info">Ninguna fila coincide con los filtros actuales.</div>`;
  }

  return `
    <div style="margin-bottom:var(--sp-2);font-size:var(--text-sm);color:var(--color-text-muted);">
      Mostrando ${filas.length} de ${state.rows.length} filas.
    </div>
    <div style="overflow-x:auto;border:1px solid var(--color-border);border-radius:var(--radius-md);">
      <table style="width:100%;border-collapse:collapse;font-size:var(--text-sm);">
        <thead style="background:var(--color-bg-subtle);position:sticky;top:0;">
          <tr>
            ${headerCell('id_empleado',    'Legajo',          'left')}
            ${headerCell('aplicaProrrateo','Regla',           'left')}
            ${headerCell('devEfectivos',   'Días calc.',      'right')}
            ${headerCell('dias_devengados','Días ERP',        'right')}
            ${headerCell('difDev',         'Dif. días',       'right')}
            ${headerCell('difProvisionDev','Dif. provisión',  'right', 'Impacto en pesos = valor_día × dif. días')}
            ${headerCell('provisionFinal', 'Provisión total', 'right')}
            ${headerCell('flagsKey',       'Saldo / Flags',   'left')}
          </tr>
        </thead>
        <tbody>
          ${filas.map(({ input, result }) => renderRow(input, result)).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function headerCell(key, label, align, tooltip = '') {
  const { sort } = state;
  const active = sort.by === key;
  const arrow  = active ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
  return `
    <th data-sort="${key}" title="${escHtml(tooltip)}"
        style="text-align:${align};padding:var(--sp-2) var(--sp-3);cursor:pointer;
               ${active ? 'color:var(--color-primary);font-weight:700;' : ''}
               user-select:none;white-space:nowrap;">
      ${escHtml(label)}${arrow}
    </th>
  `;
}

function renderRow(input, result) {
  const tieneDifReal    = Math.abs(result.difDev)         > TOL;
  const tieneDifProvAnt = result.difProvAnt !== null && Math.abs(result.difProvAnt) > TOL;
  const rowBg = tieneDifReal ? 'background:var(--color-danger-bg, transparent);' : '';

  const difColor    = tieneDifReal    ? 'var(--color-danger)' : 'var(--color-text-muted)';
  const difWeight   = tieneDifReal    ? '700'                  : '400';

  return `
    <tr data-employee-id="${escHtml(input.id_empleado)}" class="js-row"
        style="border-top:1px solid var(--color-border);cursor:pointer;${rowBg}">
      <td style="padding:var(--sp-2) var(--sp-3);font-variant-numeric:tabular-nums;font-weight:600;">
        ${escHtml(input.id_empleado)}
      </td>
      <td style="padding:var(--sp-2) var(--sp-3);">
        ${result.aplicaProrrateo
          ? '<span title="Alta posterior al 02/07; aplica 1 día cada 20 trabajados." style="padding:2px 6px;border-radius:var(--radius-sm);background:var(--color-accion);color:var(--color-accion-tx);font-size:var(--text-xs);">1/20</span>'
          : '<span style="color:var(--color-text-muted);font-size:var(--text-xs);">prop. mes</span>'}
      </td>
      <td style="padding:var(--sp-2) var(--sp-3);text-align:right;font-variant-numeric:tabular-nums;">${formatAmount(result.devEfectivos)}</td>
      <td style="padding:var(--sp-2) var(--sp-3);text-align:right;font-variant-numeric:tabular-nums;">${formatAmount(input.dias_devengados)}</td>
      <td style="padding:var(--sp-2) var(--sp-3);text-align:right;font-variant-numeric:tabular-nums;color:${difColor};font-weight:${difWeight};">
        ${result.difDev > 0 ? '+' : ''}${formatAmount(result.difDev)}
      </td>
      <td style="padding:var(--sp-2) var(--sp-3);text-align:right;font-variant-numeric:tabular-nums;color:${difColor};font-weight:${difWeight};">
        ${tieneDifReal
          ? `${result.difProvisionDev > 0 ? '+' : ''}${pesos(result.difProvisionDev)}`
          : '—'}
      </td>
      <td style="padding:var(--sp-2) var(--sp-3);text-align:right;font-variant-numeric:tabular-nums;">
        $ ${formatAmount(result.provisionFinal)}
      </td>
      <td style="padding:var(--sp-2) var(--sp-3);">${renderFlagsCell(result.flags)}</td>
    </tr>
  `;
}

function renderFlagsCell(flags) {
  if (!flags || flags.length === 0) return '';
  return flags.map(f => {
    const tone = flagTone(f.level);
    return `
      <span title="${escHtml(f.msg)}"
            style="display:inline-block;padding:2px 8px;border-radius:var(--radius-sm);
                   background:${tone.bg};color:${tone.fg};border:1px solid ${tone.border};
                   font-size:var(--text-xs);margin-right:4px;white-space:nowrap;">
        ${escHtml(f.msg)}
      </span>
    `;
  }).join('');
}

// Saldos altos = tonos suaves; críticos = un poco más fuertes pero NUNCA tan rojos
// como las diferencias de cálculo (esas son las reales).
function flagTone(level) {
  switch (level) {
    case 'info':     return { bg: 'var(--color-bg-subtle)', fg: 'var(--color-text-muted)', border: 'var(--color-border)' };
    case 'warning':  return { bg: 'var(--color-bg-subtle)', fg: 'var(--color-text)',       border: 'var(--color-warning)' };
    case 'alert':    return { bg: 'var(--color-warning-bg, var(--color-bg-subtle))', fg: 'var(--color-warning)', border: 'var(--color-warning)' };
    case 'critical': return { bg: 'var(--color-warning-bg, var(--color-bg-subtle))', fg: 'var(--color-warning)', border: 'var(--color-warning)' };
    default:         return { bg: 'var(--color-bg-subtle)', fg: 'var(--color-text-muted)', border: 'var(--color-border)' };
  }
}

// ── Filtros y sort ───────────────────────────────────────────────────────────

function applyFiltersAndSort() {
  const { filters, sort, rows } = state;
  let out = rows;

  if (filters.search) {
    const q = filters.search.toLowerCase().replace(/\*/g, '');
    out = out.filter(r => String(r.input.id_empleado).toLowerCase().includes(q));
  }
  if (filters.show === 'dif') {
    out = out.filter(r => Math.abs(r.result.difDev) > TOL);
  } else if (filters.show === 'flags') {
    out = out.filter(r => r.result.flags.length > 0);
  } else if (filters.show === 'limpias') {
    out = out.filter(r => Math.abs(r.result.difDev) <= TOL && r.result.flags.length === 0);
  }
  if (filters.minPesosDif > 0) {
    out = out.filter(r => Math.abs(r.result.difProvisionDev) >= filters.minPesosDif);
  }
  if (filters.soloProrrateo) {
    out = out.filter(r => r.result.aplicaProrrateo);
  }

  const dir = sort.dir === 'asc' ? 1 : -1;
  const get = makeSortAccessor(sort.by);
  out = [...out].sort((a, b) => {
    const va = get(a); const vb = get(b);
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va).localeCompare(String(vb)) * dir;
  });

  return out;
}

function makeSortAccessor(key) {
  switch (key) {
    case 'id_empleado':     return r => r.input.id_empleado;
    case 'aplicaProrrateo': return r => r.result.aplicaProrrateo ? 1 : 0;
    case 'devEfectivos':    return r => r.result.devEfectivos;
    case 'dias_devengados': return r => Number(r.input.dias_devengados) || 0;
    case 'difDev':          return r => r.result.difDev;
    case 'difProvisionDev': return r => Math.abs(r.result.difProvisionDev);
    case 'provisionFinal':  return r => r.result.provisionFinal;
    case 'flagsKey':        return r => r.result.flags.length === 0 ? 0
                                       : Math.max(...r.result.flags.map(f => flagWeight(f.level)));
    default:                return r => r.input.id_empleado;
  }
}

function flagWeight(level) {
  return { info: 1, warning: 2, alert: 3, critical: 4 }[level] || 0;
}

// ── Event wiring ─────────────────────────────────────────────────────────────

function wireDashboard(container) {
  const tableWrap = container.querySelector('#js-table-wrap');

  // Sort por click en header
  tableWrap.addEventListener('click', e => {
    const th = e.target.closest('th[data-sort]');
    if (th) {
      const key = th.dataset.sort;
      if (state.sort.by === key) {
        state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sort.by  = key;
        state.sort.dir = 'desc';
      }
      tableWrap.innerHTML = renderTable();
      return;
    }
    // Click en fila → detalle
    const row = e.target.closest('tr.js-row');
    if (row) {
      openDetail(row.dataset.employeeId);
    }
  });

  // Top diferencias → detalle
  container.addEventListener('click', e => {
    const btn = e.target.closest('button.js-open-detail');
    if (btn) openDetail(btn.dataset.employeeId);
  });

  // Filtros
  const reRender = () => {
    tableWrap.innerHTML = renderTable();
  };
  container.querySelector('#js-f-search').addEventListener('input', e => {
    state.filters.search = e.target.value.trim();
    reRender();
  });
  container.querySelector('#js-f-show').addEventListener('change', e => {
    state.filters.show = e.target.value;
    reRender();
  });
  container.querySelector('#js-f-min').addEventListener('input', e => {
    state.filters.minPesosDif = Number(e.target.value) || 0;
    reRender();
  });
  container.querySelector('#js-f-prorrateo').addEventListener('change', e => {
    state.filters.soloProrrateo = e.target.checked;
    reRender();
  });

  // Export
  container.querySelector('#js-export').addEventListener('click', () => {
    try {
      exportResults({
        clientName: state.clientName,
        period:     state.period,
        rows:       state.rows,
        summary:    state.summary,
      });
      showToast('Exportado a Excel.', 'success');
    } catch (err) {
      console.error('[export] Error:', err);
      showToast(`No se pudo exportar: ${err.message}`, 'danger');
    }
  });
}

// ── Modal de detalle ─────────────────────────────────────────────────────────

function openDetail(employeeId) {
  const fila = state.rows.find(r => String(r.input.id_empleado) === String(employeeId));
  if (!fila) return;

  const { input, result } = fila;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal" style="max-width:680px;max-height:90vh;overflow:auto;">
      <div class="modal__body" style="padding:var(--sp-5) var(--sp-6);">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:var(--sp-3);">
          <div>
            <h2 style="margin:0;font-size:var(--text-lg);">Legajo ${escHtml(input.id_empleado)}</h2>
            <p style="margin:var(--sp-1) 0 0;color:var(--color-text-muted);font-size:var(--text-sm);">
              Alta ${escHtml(fecha(input.fec_alta_empleado))} ·
              Imputación ${escHtml(fecha(input.fec_imputacion))} ·
              ${result.aplicaProrrateo ? 'Aplica prorrateo 1/20' : 'Aplica proporcional al mes'}
            </p>
          </div>
          <button id="js-detail-close" class="btn btn--ghost btn--sm">✕</button>
        </div>

        ${renderDetailSection('Base del cálculo', [
          ['Base de cálculo',      `$ ${formatAmount(input.base_calculo)}`],
          ['Divisor (LCT 155)',    '25'],
          ['Valor día',            `$ ${formatAmount(result.valorDia)}`],
          ['Días teóricos del año', input.dias_teoricos],
        ])}

        ${result.aplicaProrrateo
          ? renderDetailSection('Devengado bruto (regla 1/20 — alta intra-año)', [
              ['Fecha de corte',         fecha(result.fechaCorte)],
              ['Días corridos trabajados', `${result.devBrutos * 20} días`],
              ['Días devengados (÷20)',  formatAmount(result.devBrutos)],
            ])
          : renderDetailSection('Devengado bruto (proporcional al mes)', [
              ['Período',                 periodToLabel(state.period)],
              ['Fórmula',                 `${input.dias_teoricos} × (mes / 12)`],
              ['Días devengados brutos',  formatAmount(result.devBrutos)],
            ])
        }

        ${renderDetailSection('Descuento de gozados', [
          ['Días ant. (saldo años anteriores)', input.dias_ant ?? 0],
          ['Días gozados este año',             input.dias_gozados ?? 0],
          ['Descontado contra ant.',            result.gozadoContraAnt],
          ['Saldo ant. efectivo',               result.saldoAntEfectivo],
          ['Descontado contra devengado',       result.gozadoContraDev],
          ['Días devengados efectivos',         formatAmount(result.devEfectivos)],
        ])}

        ${renderDetailSection('Valuación', [
          ['Provisión devengada calc.',  `$ ${formatAmount(result.provisionDev)}`],
          ['Provisión ant. calc.',       `$ ${formatAmount(result.provisionAntCalc)}`],
          ['Provisión total calc.',      `$ ${formatAmount(result.provisionFinal)}`],
        ])}

        ${renderDetailSection('Cruce vs ERP', [
          ['Días dev. reportados ERP',   formatAmount(input.dias_devengados)],
          ['Diferencia días',            `${result.difDev > 0 ? '+' : ''}${formatAmount(result.difDev)}`,
            Math.abs(result.difDev) > TOL ? 'danger' : null],
          ['Provisión dev. del ERP',     `$ ${formatAmount(result.provisionDevErp)}`],
          ['Diferencia provisión $',     `${result.difProvisionDev > 0 ? '+' : ''}${pesos(result.difProvisionDev)}`,
            Math.abs(result.difDev) > TOL ? 'danger' : null],
          ['Provisión ant. ERP',         `$ ${formatAmount(input.provision_ant ?? 0)}`],
          ['Diferencia prov. ant.',      result.difProvAnt === null ? '— (sin mes anterior)'
                                          : pesos(result.difProvAnt),
            result.difProvAnt !== null && Math.abs(result.difProvAnt) > TOL ? 'warning' : null],
        ])}

        ${result.flags.length > 0 ? renderDetailFlags(result.flags) : ''}
      </div>
    </div>
  `;

  const close = () => overlay.remove();
  overlay.querySelector('#js-detail-close').addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  const onKey = (e) => { if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); close(); } };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

function renderDetailSection(title, rows) {
  return `
    <h3 style="margin:var(--sp-5) 0 var(--sp-2);font-size:var(--text-sm);color:var(--color-text-muted);">
      ${escHtml(title)}
    </h3>
    <table style="width:100%;border-collapse:collapse;font-size:var(--text-sm);">
      ${rows.map(([label, value, tone]) => `
        <tr>
          <td style="padding:var(--sp-1) 0;color:var(--color-text-muted);">${escHtml(label)}</td>
          <td style="padding:var(--sp-1) 0;text-align:right;font-variant-numeric:tabular-nums;
                     ${tone === 'danger'  ? 'color:var(--color-danger);font-weight:700;' : ''}
                     ${tone === 'warning' ? 'color:var(--color-warning);font-weight:600;' : ''}">
            ${escHtml(String(value))}
          </td>
        </tr>
      `).join('')}
    </table>
  `;
}

function renderDetailFlags(flags) {
  return `
    <h3 style="margin:var(--sp-5) 0 var(--sp-2);font-size:var(--text-sm);color:var(--color-text-muted);">
      Avisos (informativos)
    </h3>
    <ul style="margin:0;padding-left:var(--sp-5);font-size:var(--text-sm);">
      ${flags.map(f => `<li><strong>${escHtml(f.level)}:</strong> ${escHtml(f.msg)}</li>`).join('')}
    </ul>
  `;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function mostrarError(container, msg) {
  const resultsDiv = container.querySelector('#js-results');
  if (resultsDiv) {
    resultsDiv.innerHTML = `<div class="alert alert--danger"><span class="ic ic-error" aria-hidden="true"></span> ${escHtml(msg)}</div>`;
  }
}

function resetState() {
  state.clientName = '';
  state.period     = '';
  state.parsed     = null;
  state.rows       = [];
  state.summary    = null;
  state.filters    = { search: '', show: 'todas', minPesosDif: 0, soloProrrateo: false };
  state.sort       = { by: 'difProvisionDev', dir: 'desc' };
}

/** Fecha para mostrar: '2026-12-31' → '31/12/2026'. Lo que no reconoce lo deja igual. */
function fecha(value) {
  const iso = value instanceof Date ? value.toISOString() : String(value ?? '');
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Importe en pesos con el signo adelante: -$ 1.234,50 */
function pesos(value) {
  return `${value < 0 ? '-' : ''}$ ${formatAmount(Math.abs(value))}`;
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
