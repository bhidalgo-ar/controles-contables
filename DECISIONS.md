# DECISIONS — Controles Contables

Log de decisiones técnicas no obvias. Se va creando a demanda.

---

## 2026-06-04 — Proyecto separado de Controles Nómina

**Decisión:** Controles Contables vive en un repo aparte de Controles Nómina, aunque comparten infraestructura (CSS, utils, patrón de DB, marca H&A).

**Por qué:** Los dominios son distintos:
- Controles Nómina cruza **suma de conceptos** entre nómina maestra y resumen, agrupando por agrupadores.
- Controles Contables cruza un **valor calculado por fórmula** (provisión por legajo) contra un valor del ERP y contra el mes anterior.

Mezclarlos hubiera forzado a Nómina a violar su principio "no es herramienta de cálculo" y a Contables a heredar abstracciones (Tabulado pivote, agrupadores) que no aplican.

Reutilizamos plomería (`tokens.css`, `currency.js`, `dates.js`, `validators.js`, `toast.js`, patrón Dexie, mecánica diff abs/% de `matching.js`), no modelos de datos.

---

## 2026-06-04 — Esta herramienta sí calcula

**Decisión:** Excepción consciente al principio "no es herramienta de cálculo" de Nómina.

**Por qué:** Acá el cálculo es el **insumo del control**. Art. 155 LCT define la fórmula, el ERP la aplica, este control la audita. Si no calcula, no controla nada.

**Limitación:** La fórmula se versiona (campo `version` en `controlDefinitions`). Cualquier cambio futuro se trackea como nueva versión.

---

## 2026-06-04 — `DIVISOR_DIA_VACACIONES = 25`

**Decisión:** Constante nombrada en `js/controls/provisionVacaciones.js`, no número suelto.

**Por qué:** Art. 155 LCT — el día de vacaciones se paga dividiendo la remuneración mensual por 25, no por 30. Si la legislación cambia o un convenio especial dice otra cosa, queremos un único punto de cambio.

---

## 2026-06-04 — Devengamiento por mes completo transcurrido

**Decisión:** `mesesTrans = Number(period.slice(5, 7))` — el mes del período entero. NO proporcional al día actual dentro del mes.

**Por qué:** Asunción mientras no se valide lo contrario con Payroll (pendiente §7.4 del MD funcional). Coincide con la fórmula del SPEC §6.

**Reabrir si:** El ERP devenga proporcional y aparecen diferencias del orden de un día.

---

## 2026-06-04 — Bloque 6 (parser ERP + crossErp) bloqueado

**Decisión:** No implementar el parser del export del ERP ni el cruce calculado-vs-ERP hasta tener un export real de muestra.

**Por qué:** El SPEC §8 lo dice explícitamente. Inventar las columnas (`provisionMes`, `reversion`) sin verlas reales garantiza reescribir todo.

**Estado:** El campo `erpFields` está declarado en `provisionVacaciones.js` como POR VALIDAR. La pantalla de análisis muestra "Pendiente — esperando export ERP" en la sección del cruce.

---

## 2026-06-04 — Split provisión-del-mes / reversión bloqueado

**Decisión:** En esta entrega, `compute()` calcula solo el **saldo** (§3.1 del MD). NO calcula el split en provisión-del-mes y reversión (§3.2).

**Por qué:** El split depende de saber si Días Gozados / Pagados del input son **del mes** o **acumulados del año** (pendiente §7.1 del MD). Hasta que Payroll lo confirme, cualquier implementación es adivinar.

**Reabrir cuando:** Payroll confirme la semántica de gozados/pagados.
