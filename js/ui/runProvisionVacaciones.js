// runProvisionVacaciones.js — Pantalla mínima end-to-end del control.
//
// Permite cargar el reporte de Meta4, elegir período y empresa, ejecutar el control
// y ver resultados crudos por legajo. NO persiste todavía (eso es bloque siguiente).
//
// Es una pantalla "preview" pensada para que Willy valide la fórmula con datos reales
// antes de invertir en el wizard formal (bloque 8).

import { parseFile } from '../parsers/reporteVacaciones.js';
import { runControl } from '../engine/controlRunner.js';
import { periodOptions, periodToLabel } from '../utils/dates.js';
import { formatAmount } from '../utils/currency.js';
import { showToast } from './toast.js';

export function render(container) {
  const periods = periodOptions(13);

  container.innerHTML = `
    <div class="page-content">
      <h1>Provisión de Vacaciones</h1>
      <p class="text-muted" style="max-width:60ch;">
        Cargá el reporte de Meta4 (<code>reporte_vacaciones.xlsx</code>) del mes que querés controlar.
        La herramienta recalcula los devengados y la valuación, y los cruza contra los valores
        reportados por el ERP — empleado por empleado.
      </p>

      <form id="js-run-form" style="display:grid;gap:var(--sp-4);max-width:520px;margin-top:var(--sp-5);">
        <label style="display:flex;flex-direction:column;gap:var(--sp-1);">
          <span class="form-label">Empresa / Cliente</span>
          <input type="text" id="js-client-name" required placeholder="Ej: EMPRESA 1"
                 class="form-input" autocomplete="off">
        </label>

        <label style="display:flex;flex-direction:column;gap:var(--sp-1);">
          <span class="form-label">Período a controlar</span>
          <select id="js-period" required class="form-input">
            ${periods.map(o => `<option value="${o.value}">${escHtml(o.label)}</option>`).join('')}
          </select>
        </label>

        <label style="display:flex;flex-direction:column;gap:var(--sp-1);">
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

  const form = container.querySelector('#js-run-form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    procesar(container).catch(err => {
      console.error('[run] Error inesperado:', err);
      mostrarError(container, err.message || 'Ocurrió un error inesperado.');
    });
  });
}

async function procesar(container) {
  const clientName = container.querySelector('#js-client-name').value.trim();
  const period     = container.querySelector('#js-period').value;
  const fileInput  = container.querySelector('#js-file');
  const file       = fileInput.files[0];
  const resultsDiv = container.querySelector('#js-results');

  if (!clientName) { showToast('Cargá el nombre de la empresa.', 'warning'); return; }
  if (!file)        { showToast('Cargá el archivo Excel.',       'warning'); return; }

  resultsDiv.innerHTML = `
    <div class="alert alert--info">
      <span class="spinner" style="margin-right:var(--sp-2);"></span>
      Procesando el archivo&hellip;
    </div>
  `;

  const t0 = performance.now();
  const parsed = await parseFile(file);
  const { rows, summary } = runControl({ period, parsedRows: parsed.rows });
  const ms = Math.round(performance.now() - t0);

  console.log(`[run] ${parsed.totalRows} filas leídas, ${rows.length} procesadas en ${ms}ms`);
  console.log('[run] summary:', summary);

  resultsDiv.innerHTML = renderResults({
    clientName, period, parsed, rows, summary, ms,
  });
  showToast(`Procesadas ${rows.length} filas en ${ms} ms`, 'success');
}

function renderResults({ clientName, period, parsed, rows, summary, ms }) {
  const filasConProblemas = rows.filter(r =>
    Math.abs(r.result.difDev) > 0.01 ||
    (r.result.difProvAnt !== null && Math.abs(r.result.difProvAnt) > 0.01) ||
    r.result.flags.length > 0
  );

  const erroresHtml = parsed.errors.length === 0 ? '' : `
    <details style="margin-top:var(--sp-4);">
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

  return `
    <h2 style="margin-top:0;">
      Resumen — ${escHtml(clientName)} · ${escHtml(periodToLabel(period))}
    </h2>
    <p class="text-muted" style="font-size:var(--text-sm);">
      ${parsed.totalRows} filas leídas, ${rows.length} procesadas en ${ms} ms.
    </p>

    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));gap:var(--sp-3);margin:var(--sp-4) 0;">
      ${tarjeta('Procesadas',         summary.total)}
      ${tarjeta('Diferencias dev.',   summary.diferenciasDev, summary.diferenciasDev > 0 ? 'danger' : 'success')}
      ${tarjeta('Diferencias prov. ant.', summary.diferenciasProvAnt + ' / ' + summary.cruzadasProvAnt, summary.diferenciasProvAnt > 0 ? 'danger' : 'info')}
      ${tarjeta('Sin cruce previo',   summary.sinCrucePrev,    summary.sinCrucePrev > 0 ? 'warning' : 'success')}
      ${tarjeta('Flags totales',      summary.flagsTotal,
        summary.flagsCritical > 0 ? 'danger' :
        summary.flagsAlert    > 0 ? 'warning' :
        summary.flagsWarning  > 0 ? 'info'    : 'success')}
      ${tarjeta('Provisión total $',  '$ ' + formatAmount(summary.provisionTotal))}
    </div>

    ${erroresHtml}

    <h2 style="margin-top:var(--sp-6);">
      Filas con diferencias o flags
      <small style="font-weight:400;color:var(--color-text-muted);">(${filasConProblemas.length})</small>
    </h2>
    ${filasConProblemas.length === 0
      ? `<div class="alert alert--success">Sin diferencias ni flags. Todo cruza limpio contra el ERP.</div>`
      : tablaFilas(filasConProblemas)
    }
  `;
}

function tarjeta(label, value, tone = 'info') {
  const colors = {
    info:    'var(--color-primary)',
    success: 'var(--color-success)',
    warning: 'var(--color-warning)',
    danger:  'var(--color-danger)',
  };
  return `
    <div style="padding:var(--sp-3) var(--sp-4);border:1px solid var(--color-border);border-radius:var(--radius-md);background:var(--color-surface);">
      <div style="font-size:var(--text-xs);color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;">${escHtml(label)}</div>
      <div style="font-size:var(--text-xl);font-weight:600;color:${colors[tone] || colors.info};margin-top:var(--sp-1);">${escHtml(String(value))}</div>
    </div>
  `;
}

function tablaFilas(filas) {
  return `
    <div style="overflow-x:auto;border:1px solid var(--color-border);border-radius:var(--radius-md);">
      <table style="width:100%;border-collapse:collapse;font-size:var(--text-sm);">
        <thead style="background:var(--color-surface-2);">
          <tr>
            <th style="text-align:left;padding:var(--sp-2) var(--sp-3);">Legajo</th>
            <th style="text-align:right;padding:var(--sp-2) var(--sp-3);">Días dev. calc.</th>
            <th style="text-align:right;padding:var(--sp-2) var(--sp-3);">Días dev. ERP</th>
            <th style="text-align:right;padding:var(--sp-2) var(--sp-3);">Dif. días</th>
            <th style="text-align:right;padding:var(--sp-2) var(--sp-3);">Provisión calc.</th>
            <th style="text-align:right;padding:var(--sp-2) var(--sp-3);">Dif. prov. ant.</th>
            <th style="text-align:left;padding:var(--sp-2) var(--sp-3);">Flags</th>
          </tr>
        </thead>
        <tbody>
          ${filas.map(({ input, result }) => `
            <tr style="border-top:1px solid var(--color-border);">
              <td style="padding:var(--sp-2) var(--sp-3);font-family:var(--font-mono, monospace);">${escHtml(input.id_empleado)}</td>
              <td style="padding:var(--sp-2) var(--sp-3);text-align:right;">${formatAmount(result.devEfectivos)}</td>
              <td style="padding:var(--sp-2) var(--sp-3);text-align:right;">${formatAmount(input.dias_devengados)}</td>
              <td style="padding:var(--sp-2) var(--sp-3);text-align:right;color:${Math.abs(result.difDev) > 0.01 ? 'var(--color-danger)' : 'inherit'};">${formatAmount(result.difDev)}</td>
              <td style="padding:var(--sp-2) var(--sp-3);text-align:right;">$ ${formatAmount(result.provisionFinal)}</td>
              <td style="padding:var(--sp-2) var(--sp-3);text-align:right;color:${result.difProvAnt !== null && Math.abs(result.difProvAnt) > 0.01 ? 'var(--color-danger)' : 'inherit'};">${result.difProvAnt === null ? '—' : '$ ' + formatAmount(result.difProvAnt)}</td>
              <td style="padding:var(--sp-2) var(--sp-3);">${renderFlags(result.flags)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderFlags(flags) {
  if (flags.length === 0) return '';
  const colors = {
    info:     'var(--color-primary)',
    warning:  'var(--color-warning)',
    alert:    'var(--color-warning)',
    critical: 'var(--color-danger)',
  };
  return flags.map(f => `
    <span title="${escHtml(f.msg)}"
          style="display:inline-block;padding:2px 6px;border-radius:var(--radius-sm);background:${colors[f.level] || 'var(--color-surface-2)'};color:white;font-size:var(--text-xs);margin-right:4px;text-transform:uppercase;">
      ${escHtml(f.level)}
    </span>
  `).join('');
}

function mostrarError(container, msg) {
  const resultsDiv = container.querySelector('#js-results');
  resultsDiv.innerHTML = `<div class="alert alert--danger">❌ ${escHtml(msg)}</div>`;
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
