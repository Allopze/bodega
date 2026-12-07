# UIUX-260 — Estado, contra el código de HEAD, de los diferidos y parciales que dejó el cierre de la auditoría del 2026-11-28 (3 diferidos, 17 parciales)

Severidad: Informational · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8193-8232._

---

#### UIUX-260 — Estado, contra el código de HEAD, de los diferidos y parciales que dejó el cierre de la auditoría del 2026-11-28 (3 diferidos, 17 parciales)

**Severidad:** Informational

**Regla incumplida:** Cierre de `AUDITORIA_UI_MANTENCION_2026-11-28.md` («249 hechos, 17 parciales, 3 diferidos») y `PLAN_UI_MANTENCION_2026-11-29.md` §1

**Rutas afectadas:** las del Panel, OT, Notas, Equipos y la app del mecánico (ver cada fila)

**Archivo y líneas:**
ver tabla

**Evidencia:** [sólo estático salvo donde se indica]; verificado con `grep`/lectura en HEAD `51aa0747c`:
```
Diferidos
UI-NP-27  Antigüedad de la nota desde el servidor, no desde el pedido ......... SIGUE VIGENTE   mant_parts_notes no tiene `requested_at` (columnas: id, code, …, created_at, updated_at, …, legacy_without_work_order)
UI-OT-36  Diálogo único de jefatura (registrar trabajo y salida) ............... SIGUE VIGENTE   `components/mantencion/jefatura/ot/record/*` es el mismo asistente de 4 pasos de la PWA
UI-PAN-6  Hitos fijos y pendiente trazada ...................................... RESUELTO        `lib/mantencion/milestones*.ts`, `confirm-milestone.tsx`, commits 31cbd74a2/9ad93cfa9/b7879ae07
Parciales
UI-PAN-9  Cifras sin enlace en Correctivo y Preventivo ......................... SIGUE VIGENTE   corrective-panel.tsx:28-31 («Ninguna cifra enlaza todavía … pendiente»); preventive-panel.tsx:25-35 (8 cifras sin `href`)
UI-OT-13  Sin filtro por «Tipo de acción» en la lista de OT .................... SIGUE VIGENTE   ot-list-filters.tsx (búsqueda, faena, mecánico, período)
UI-NP-19  Casilla (Checkbox) bajo 44 px ......................................... SIGUE VIGENTE   → MAN-13
UI-APP-24 Pies «Cerrar» duplicados en tres hojas de sólo lectura ................ SIGUE VIGENTE   record-detail-sheet.tsx:156, equipment-history-sheet.tsx:76,113, history-search-sheet.tsx:14 (= SIM-APP-9)
UI-APP-31 Miniaturas de la correctiva se quitan al instante ..................... SIGUE VIGENTE   → MAN-03
UI-OT-35  Tarjeta de OT del PC: sólo el folio es enlace ......................... SIGUE VIGENTE   ot-table.tsx:158 (se resuelve con la corrección de MAN-06: el título pasa a ser el enlace de toda la tarjeta)
UI-TRV-7  Ternario de unidad en corrective-table.tsx ............................ SIGUE VIGENTE   corrective-table.tsx:117,160 (`unit === "km" ? "Odómetro" : "Horómetro"`)
UI-PAN-42 Cumplimiento de Preventivo en CrossFilterBars ......................... SIGUE VIGENTE   preventive-panel.tsx:176
UI-OT-2   Falta el botón «Cerrar y ver los cambios» ............................. SUSTANCIA RESUELTA  use-ot-action.ts:21-46 congela la versión y dice «La orden cambió mientras la tenías abierta…»; sólo falta el botón
No verificados en esta pasada: UI-NP-7 (2), UI-NP-9, UI-EQ-6, UI-FIC-6, UI-APP-13, UI-PAN-22, UI-APP-36, UI-TRV-13
```
Además, de la auditoría de simplificación del 30-11 siguen vigentes en HEAD: SIM-HIS-4 (dos botones por tarjeta del Historial en el teléfono: `history-table.tsx:144-154`, → MAN-06) y SIM-APP-9 (arriba).

**Impacto concreto:** ninguno nuevo; sirve para no volver a abrir lo ya resuelto y para priorizar los que siguen. UI-PAN-9 es el único que incumple una regla que las excepciones de tablero no relajan (la accionabilidad de las cifras).

**Corrección:** ver cada ID; para UI-PAN-9, que `correctiveStatBar`/`preventiveStatBar` acepten `href` por cifra (`SummaryStat.href`, ya soportado por `SummaryBar`) hacia el subconjunto del Historial/Registros que cuenta lo mismo.

**Novedad:** Ya reportado (los IDs de la tabla) — sigue vigente donde se indica

**Origen:** MAN-25
