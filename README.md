# Controles Contables — Hidalgo & Asociados

Herramienta interna de H&A para validar cálculos contables de payroll (provisiones, cargas sociales, conciliaciones) contra lo que asienta el ERP, empleado por empleado y mes a mes.

**Primer control disponible:** Provisión de Vacaciones (en construcción — MVP).

---

## Cómo correrla

Requiere un servidor HTTP local porque usa ES modules (no funciona con `file://`).

**Recomendado:** VS Code + extensión Live Server → clic derecho en `index.html` → "Open with Live Server".

Cualquier static server sirve igual:
```
npx serve .
# o
python -m http.server 8000
```

---

## Stack

- HTML + Vanilla JS (ES modules), sin framework, sin build.
- SheetJS (CDN) para parsear Excel.
- Dexie.js (CDN) sobre IndexedDB para persistencia local.
- CSS plano con variables (paleta H&A).

Todos los datos se procesan **100% en el navegador**. Nada sale a internet (salvo los CDNs de librerías).

---

## Estructura

Ver `CLAUDE.md` §3 para el layout detallado.

---

## Estado actual

| Bloque | Descripción | Estado |
|--------|-------------|--------|
| 1 | Bootstrap (estructura, CSS, plomería, index.html, main.js) | ✅ |
| 2 | Modelo Dexie (clients, controlDefinitions, fileProfiles, sessions) | ⏳ |
| 3 | Definición `provisionVacaciones` + fórmula + test de aceptación | ⏳ |
| 4 | Parser Excel empleados + UI de mapeo | ⏳ |
| 5 | controlRunner + crossTemporal + wizard + resultsView | ⏳ |
| 6 | Parser ERP + crossErp | 🚫 bloqueado (espera export real de muestra) |
| 7 | Pantalla de análisis completa | parcial (se hace en 5, se completa con 6) |
| 8 | Export Excel + sessionsList + marcar definitiva | ⏳ |

---

## Documentación

- `CLAUDE.md` — convenciones para sesiones de Claude Code.
- `DECISIONS.md` — log de decisiones técnicas.
- `../Controles Varios/CONTROL-Provision-Vacaciones.md` — definición funcional del primer control (vive en el repo de Nómina por ahora).
- `../Controles Varios/SPEC-Controles-Contables.md` — spec técnica que originó este repo.
