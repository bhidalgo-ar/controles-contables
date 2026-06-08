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

---

## 2026-06-08 — Prorrateo intra-año: condición precisa (corrección del 04/06)

**Decisión:** El prorrateo 1/20 aplica únicamente cuando **ambas condiciones se cumplen**:

1. `año(fec_alta_empleado) === año(period)` (alta en el mismo año del run).
2. `fec_alta_empleado >= 02/07/<año del period>` (igual o posterior al 2 de julio).

En cualquier otro caso, el devengado bruto se calcula como `dias_teoricos × (mes_period / 12)` (proporcional al mes).

| Caso | Año alta vs año run | Alta vs 02/07 | Fórmula |
|---|---|---|---|
| Alta vieja | menor | — | proporcional al mes |
| Alta este año, pre-julio | igual | `<` 02/07 | proporcional al mes |
| Alta este año, post-julio | igual | `>=` 02/07 | **prorrateo 1/20** |
| Alta futura (no debería ocurrir) | mayor | — | proporcional al mes |

**Por qué la condición del año es importante:** la versión original del 04/06 usaba solo la comparación de fechas (`fec_alta > fechaLimite`), lo cual era correcto para los casos comunes pero permitía un edge case: un alta de 2027 leída en un run de 2026 hubiera caído en 1/20 con días corridos negativos. La nueva condición es robusta y explícita.

**Borde corregido:** la regla es **`>= 02/07`** (igual o mayor), no `> 02/07`. Una alta exactamente del 02/07/2026 entra en prorrateo.

**Por qué (LCT Art. 153):** para tener el período completo de vacaciones hay que haber trabajado al menos el 50 % del año calendario. El 02/07 es el corte H&A para verificar ese 50 %. Si el empleado ya estaba en plantilla al inicio del año (alta < año actual), por definición trabajó el 100 % de su antigüedad disponible este año → no aplica el prorrateo.

**Casos cubiertos en el test:**
- alta 1977-01-20 con mes=5/2026 → proporcional ✓
- alta 2025-08-15 con run 2026-05 → proporcional ✓ (post-julio pero año anterior)
- alta 2026-07-01 con run 2026-12 → proporcional ✓ (un día antes del corte)
- alta 2026-07-02 con run 2026-12 → 1/20 ✓ (igual al corte)
- alta 2026-10-03 con run 2026-12 → 1/20, 90 días/20 = 4.5 ✓
- alta 2027-03-15 con run 2026-05 → proporcional ✓ (alta futura, no rompe)

---

## 2026-06-04 — Orden de descuento de días gozados

**Decisión:** En `compute()`, los `dias_gozados` se descuentan **primero contra `dias_ant`** (saldo de años anteriores) y solo el remanente se descuenta contra el devengado del año en curso.

```
gozado_contra_ant  = min(dias_gozados, dias_ant)
saldo_ant_efectivo = dias_ant - gozado_contra_ant
gozado_contra_dev  = dias_gozados - gozado_contra_ant
dev_efectivos      = max(0, dev_brutos - gozado_contra_dev)
```

**Por qué:** Criterio contable de H&A — los días viejos vencen primero. Si un empleado tomó 10 días y arrastra 14 de años anteriores, esos 10 salen del saldo viejo, no del nuevo. Esto evita inflar artificialmente la rotación del saldo del año en curso.

---

## 2026-06-04 — El motor recalcula `dias_devengados` y cruza vs ERP

**Decisión:** `dias_devengados` viene en el Excel del ERP, pero `compute()` lo recalcula desde `dias_teoricos` + período + fecha de alta y devuelve `devEfectivos`. El cruce calculado-vs-reportado es `difDev = devEfectivos - row.dias_devengados`.

**Por qué:** El objetivo del control es auditar el ERP, no confiar en él. Si Meta4 mete un mes mal, el control lo tiene que detectar — para eso reconstruimos la fórmula localmente.

**Tolerancia esperada:** Diferencias de ±0.01 día por redondeo del ERP a 2 decimales son normales. La UI debe usar esa tolerancia para distinguir "ruido de redondeo" de "diferencia real".

---

## 2026-06-04 — `provision_ant` se cruza solo si existe sesión final del mes anterior

**Decisión:** `compute()` recibe `prevRow` (la fila del mismo empleado en la sesión final del mes anterior). Si existe, devuelve `difProvAnt = prevRow.provisionFinal - row.provision_ant`. Si no existe (primera corrida del control), `difProvAnt = null` y la UI muestra **"no cruzado"** en lugar de un número.

**Por qué:** No tenemos manera de validar el saldo arrastrado del primer mes — el ERP es la única fuente. A partir del segundo mes, ya tenemos historial propio y podemos detectar si Meta4 movió un saldo sin justificación.

---

## 2026-06-04 — Un solo parser para `reporte_vacaciones.xlsx`

**Decisión:** El SPEC original asumía dos parsers separados: `empleadosVacaciones.js` (input) y `erpVacaciones.js` (export del ERP, bloqueado). Después de ver el reporte real de Meta4 (`reporte_vacaciones.xlsx`), se concluye que **el input y el "export del ERP" son el mismo archivo**: trae base, días teóricos, fec_alta, etc. (input) y a la vez `dias_devengados` y `provision_ant` ya calculados por Meta4 (referencia ERP).

Implementación: un único parser `js/parsers/reporteVacaciones.js`. El cruce calculado-vs-ERP queda implícito dentro de `compute()` como `difDev` y `difProvAnt`.

**Por qué:** No tiene sentido separar dos parsers si vienen del mismo archivo. Mantenerlos separados nos forzaría a inventar campos para `erpFields[]` que no existen como columnas independientes.

**Reabrir si:** Aparece un segundo Excel del ERP con campos no presentes en `reporte_vacaciones` (ej. `provisionMes`, `reversion` del SPEC §3.2). Ahí sí agregamos `erpVacaciones.js` como segundo parser y un cruce dedicado en `engine/crossErp.js`.

---

## 2026-06-04 — Tolerancia de redondeo en cruces

**Decisión:** Diferencias entre calculado y reportado menores a **0,01** (un centésimo de día o de peso) se consideran ruido de redondeo y NO se cuentan en `summary.diferenciasDev` ni `summary.diferenciasProvAnt`. El valor crudo de la diferencia (`difDev`, `difProvAnt`) se sigue exponiendo por fila para que la UI lo muestre.

**Por qué:** El ERP redondea a 2 decimales. Calcular sin redondear y comparar sin tolerancia generaría falsos positivos en cada fila. La tolerancia 0,01 es el límite natural del formato del ERP.

---

## 2026-06-04 — Pantalla preview sin persistencia

**Decisión:** La pantalla `#/run/provisionVacaciones` (mini-bloque-8) NO persiste sesiones en IndexedDB todavía. Solo carga el archivo, ejecuta el control y muestra resultados.

**Por qué:** El objetivo de esta vista es que Willy valide la fórmula contra datos reales lo antes posible. Agregar persistencia + UI de sesiones guardadas + cruce temporal real requiere bloque 8 completo. Una vez validada la fórmula, se construye el wizard formal con persistencia.

**Reabrir cuando:** Willy confirme que la fórmula está bien y queramos cruzar mes contra mes.

---

## 2026-06-04 — Flags por fila (no son errores, son alertas)

**Decisión:** `compute()` devuelve un array `flags[]` con tres niveles de severidad para `dias_ant`:

| Condición                          | Nivel      |
|------------------------------------|------------|
| `dias_ant > dias_teoricos`         | `warning`  |
| `dias_ant > 2 × dias_teoricos`     | `alert`    |
| `dias_ant > 3 × dias_teoricos`     | `critical` |

Y un flag `info` cuando `tipo ≠ 1` (mientras no sepamos qué representan los otros tipos, solo los listamos como "revisar").

**Por qué:** Un saldo de vacaciones que supera al teórico anual indica que el empleado no las está tomando. Más del doble es señal de licencia mal cargada o riesgo contable; más del triple casi seguro es un error de carga.
