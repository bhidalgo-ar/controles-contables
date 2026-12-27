// main.js — Bootstrap de la app
//
// Responsabilidades:
//   1. Verificar que las librerías externas (SheetJS y Dexie) cargaron bien.
//   2. Configurar el banner de privacidad y el toggle de tema.
//   3. Enrutar por hash a la pantalla correspondiente.
//
// Rutas previstas (se irán habilitando bloque por bloque):
//   #/                                             → lista de clientes
//   #/client/:clientId                             → sesiones del cliente
//   #/wizard/provision-vacaciones/:clientId        → wizard del control
//   #/results/:sessionId                           → pantalla de resultados

const APP_VERSION = '0.1.0-mvp';
const root = document.getElementById('js-app-root');

// ── Toast (notificaciones flotantes) ──────────────────────────────────────────
const toastContainer = document.createElement('div');
toastContainer.className = 'toast-container';
document.body.appendChild(toastContainer);

export function showToast(message, type = 'info', durationMs = 4000) {
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.textContent = message;
  toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), durationMs);
}

// ── Banner de privacidad ──────────────────────────────────────────────────────
function setupPrivacyBanner() {
  const banner   = document.getElementById('js-privacy-banner');
  const closeBtn = document.getElementById('js-banner-close');
  if (!banner || !closeBtn) return;

  if (sessionStorage.getItem('privacy-banner-dismissed')) {
    banner.style.display = 'none';
  }

  closeBtn.addEventListener('click', () => {
    banner.style.display = 'none';
    sessionStorage.setItem('privacy-banner-dismissed', '1');
  });
}

// ── Router ────────────────────────────────────────────────────────────────────
async function handleRoute() {
  const hash  = window.location.hash || '#/';
  const parts = hash.replace('#/', '').split('/').filter(Boolean);

  updateHeaderNav(hash);

  try {
    if (parts.length === 0) {
      renderHome(root);
    } else if (parts[0] === 'run' && parts[1] === 'provisionVacaciones') {
      const mod = await import('./ui/runProvisionVacaciones.js');
      mod.render(root);
    } else {
      renderPlaceholder(root, hash);
    }
  } catch (err) {
    console.error('[main] Error al renderizar pantalla:', err);
    root.innerHTML = `
      <div class="page-content">
        <div class="alert alert--danger">
          <span class="ic ic-error" aria-hidden="true"></span> Ocurrió un error inesperado: ${escHtml(err.message)}
          <br><br>
          <a href="#/">← Volver al inicio</a>
        </div>
      </div>
    `;
  }
}

function renderHome(container) {
  container.innerHTML = `
    <div class="page-content">
      <h1>Controles Contables</h1>
      <p class="text-muted" style="max-width:65ch;">
        Herramienta interna de H&amp;A para validar cálculos contables de payroll
        (provisiones, cargas sociales, conciliaciones) contra lo que asienta el ERP,
        empleado por empleado y mes a mes.
      </p>

      <div class="alert alert--info" style="margin-top: var(--sp-4);">
        <span class="ic ic-aviso" aria-hidden="true"></span> <strong>MVP en construcción.</strong> Esta vista previa permite probar la fórmula
        de Provisión de Vacaciones con datos reales sin guardar ni cruzar contra meses anteriores.
      </div>

      <div style="margin-top: var(--sp-5);">
        <a href="#/run/provisionVacaciones" class="btn btn--primary">
          Probar Provisión de Vacaciones →
        </a>
      </div>
    </div>
  `;
}

function renderPlaceholder(container, hash) {
  container.innerHTML = `
    <div class="page-content">
      <div class="alert alert--info">
        <span class="ic ic-aviso" aria-hidden="true"></span> Pantalla no disponible todavía: <code>${escHtml(hash)}</code>
        <br><br>
        <a href="#/">← Volver al inicio</a>
      </div>
    </div>
  `;
}

function updateHeaderNav(hash) {
  const nav = document.getElementById('js-header-nav');
  if (!nav) return;

  if (hash === '#/' || hash === '') {
    nav.innerHTML = '';
  } else {
    nav.innerHTML = `<a href="#/" class="btn btn--ghost btn--sm"><span class="ic ic-volver" aria-hidden="true"></span> Inicio</a>`;
  }
}

// ── Tema claro / oscuro ───────────────────────────────────────────────────────

function initTheme() {
  const stored = localStorage.getItem('theme');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = stored === 'dark' || (!stored && prefersDark);
  applyTheme(isDark, false);
}

function applyTheme(dark, save = true) {
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const btn = document.getElementById('js-theme-toggle');
  if (btn) btn.innerHTML = `<span class="ic ic-${dark ? 'sol' : 'luna'}" aria-hidden="true"></span>`;
  if (save) localStorage.setItem('theme', dark ? 'dark' : 'light');
}

function setupThemeToggle() {
  const btn = document.getElementById('js-theme-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    applyTheme(!isDark);
  });
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  console.log(`[Controles Contables] v${APP_VERSION} — iniciando`);

  /* global XLSX, Dexie */
  if (typeof XLSX === 'undefined') {
    console.warn('[main] SheetJS no está disponible. El parsing de Excel no funcionará.');
    showToast('No se pudo cargar SheetJS. Verificá tu conexión a internet.', 'danger', 8000);
  }
  if (typeof Dexie === 'undefined') {
    console.error('[main] Dexie.js no está disponible. La base de datos no funcionará.');
    showToast('No se pudo cargar Dexie.js. Verificá tu conexión a internet.', 'danger', 8000);
    root.innerHTML = `
      <div class="page-content">
        <div class="alert alert--danger">
          <span class="ic ic-error" aria-hidden="true"></span> <strong>La app no puede funcionar sin la librería de base de datos (Dexie.js).</strong><br>
          Verificá que tenés conexión a internet (se necesita para descargar las librerías la primera vez).
        </div>
      </div>
    `;
    return;
  }

  initTheme();
  setupPrivacyBanner();
  setupThemeToggle();

  window.addEventListener('hashchange', handleRoute);
  await handleRoute();

  console.log('[Controles Contables] Listo.');
}

document.addEventListener('DOMContentLoaded', init);

function escHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
