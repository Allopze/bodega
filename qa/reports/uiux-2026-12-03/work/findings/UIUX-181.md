# UIUX-181 — Soporte: prioridad sin etiqueta («Critica» sin tilde) y tres nombres para la misma prioridad; el límite de adjunto es fijo

Severidad: Low · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6311-6332._

---

#### UIUX-181 — Soporte: prioridad sin etiqueta («Critica» sin tilde) y tres nombres para la misma prioridad; el límite de adjunto es fijo

**Severidad:** Low

**Regla incumplida:** A6 (enums crudos; vocabulario); Checklist: terminology consistency

**Rutas afectadas:** /soporte, /soporte/[id], /soporte/nuevo

**Archivo y líneas:**
app/(app)/soporte/report-list.tsx:87 (`<TableCell className="capitalize">{r.priority}</TableCell>`); app/(app)/soporte/[id]/page.tsx:186 (`<p className="capitalize">{report.priority}</p>`); app/(app)/soporte/feedback-filters.tsx:20-25 («Crítica»); app/(app)/soporte/nuevo/report-form.tsx:30 («Crítico»), 180 (`Máx. 20 MB.` literal); app/(app)/admin/parametros-operativos/ops-settings-form.tsx:213-228 (el máximo de adjunto es configurable de 1 a 20 MB)

**Evidencia:** [ejecución] Fila leída de la tabla de /soporte: `Sugerencia | Reporte de demostración 2 | Test User | Critica | Abierto …`. El filtro dice «Crítica», el formulario «Crítico» y la lista/ficha «Critica».

**Impacto concreto:** palabra mal escrita en la columna que el gestor usa para priorizar, y el formulario promete 20 MB aunque el administrador haya bajado el tope.

**Corrección:** `FEEDBACK_PRIORITY_LABELS` compartido (junto a `FEEDBACK_TIPO_LABELS`) usado en lista, ficha, filtros y formulario; pasar `feedbackAttachmentMaxMb` del servidor a `ReportForm`.

**Novedad:** Nuevo

**Origen:** ADM-29
