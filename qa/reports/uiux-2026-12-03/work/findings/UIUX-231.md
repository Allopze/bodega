# UIUX-231 — Las alertas de la lista de Registros y del Historial dicen el estado («Salto de lectura», «Equipo sin identificar»), no la acción que las resuelve

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7491-7518._

---

#### UIUX-231 — Las alertas de la lista de Registros y del Historial dicen el estado («Salto de lectura», «Equipo sin identificar»), no la acción que las resuelve

**Severidad:** Low

**Regla incumplida:** TB3 («una alerta dice qué hacer, no sólo qué pasa»; el estado queda en el `title`/`aria-label`)

**Rutas afectadas:** `/mantencion/registros` (columna «Alerta» y tarjeta móvil), `/mantencion/registros/historicos`

**Archivo y líneas:**
`lib/services/mantencion/records-filters.ts:26-33`; `components/mantencion/jefatura/registros/records-table.tsx:46-57`; `components/mantencion/historial/history-table.tsx:25-34`

**Evidencia:** [sólo estático]
```
salto: "Salto de lectura", fuera: "Fuera de faena", hito: "Hito por confirmar", duplicado: "Preventiva duplicada", sin_ot: "Registro sin OT"   // records-filters.ts:26-33
{labels.map((label) => <span key={label}>{label}</span>)}                                                                                    // records-table.tsx:53
<span ...>Equipo sin identificar</span> / <span ...>Faena sin identificar</span>                                                              // history-table.tsx:28-29
```
Cada alerta de registro ya tiene su acción en el detalle (`recordAlertTags` trae `action`: «Compárala con el uso real…; pide una corrección con “Observar”», «Confirma que el equipo trabajó ahí…», el botón «Confirmar hito»; `record-alerts.ts:69-206`) y el detalle del Historial tiene el formulario «Identificar» (`historical-link-form.tsx:50`), pero la fila de la lista sólo muestra el sustantivo.

**Impacto concreto:** quien revisa 25 filas por página lee 25 estados y debe abrir cada registro para saber qué hacer; con el verbo en la fila («Confirmar hito», «Identificar equipo», «Revisar lectura») la cola se puede ordenar mentalmente por tarea.

**Corrección:** añadir `actionLabel` al mapa único (`RECORD_ALERT_LABEL` → `{ state, action }`), mostrar la acción en `RecordAlertCell` y dejar el estado en `title`/`aria-label`; en Historial, «Identificar equipo» / «Identificar faena» enlazando al detalle donde está el formulario. La acción de servidor ya valida alcance y permiso: sólo se mostraría a quien puede (TB3).

**Novedad:** Nuevo

**Origen:** MAN-16
