# UIUX-60 — «Descartar» datos guardados sin enviar (cola offline) se ejecuta con un clic y sin confirmar

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3314-3339._

---

#### UIUX-60 — «Descartar» datos guardados sin enviar (cola offline) se ejecuta con un clic y sin confirmar

**Severidad:** Medium

**Regla incumplida:** Checklist «destructive-action confirmation»; DESIGN.md §Estados («que no se pierda lo tecleado al fallar la red», brief de interfaces de faena)

**Rutas afectadas:** `/prevencion/incidentes/reportar` (reporte guardado sin conexión), `/prevencion/inspecciones/[runId]` (conflicto de cambios y cierre guardado)

**Archivo y líneas:**
`app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:266-285` (`discardQueuedIncidentReport` en el `onClick`, sólo `toast.success`); `app/(app)/prevencion/inspecciones/[runId]/_components/run-status.tsx:84`, `:128`, `:172` («Descartar mis cambios», «Descartar» y «Descartar» del cierre)

**Evidencia:** [sólo estático]
```
incident-report-form.tsx:273  onClick={async () => { try { await discardQueuedIncidentReport(userId, entry.id); await refreshLocalQueue(); toast.success("Reporte guardado descartado")
run-status.tsx:84  <Button type="button" size="sm" variant="ghost" disabled={resyncing} onClick={onDiscard}>Descartar mis cambios</Button>
```

**Impacto concreto:** en terreno con mala señal, el botón «Descartar» está junto a «Recuperar»; un toque equivocado borra para siempre un reporte de incidente o un cierre de inspección que sólo existía en el teléfono (no hay copia en el servidor).

**Corrección:** `ConfirmDialog` («Se perderá el reporte guardado en este teléfono. No se puede deshacer») con blanco ≥ 44 px, y hacer «Recuperar» la acción primaria.

**Novedad:** Nuevo

**Origen:** SCN-25
