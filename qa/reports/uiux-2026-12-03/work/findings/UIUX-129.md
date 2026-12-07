# UIUX-129 — Solicitudes de derechos (ARCO): hasta cinco botones por fila y el plazo legal no se señala

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4951-4972._

---

#### UIUX-129 — Solicitudes de derechos (ARCO): hasta cinco botones por fila y el plazo legal no se señala

**Severidad:** Medium

**Regla incumplida:** TB4 (una acción contextual a la vista, el resto en `RowActions`), TB3, TB5, TB7

**Rutas afectadas:** /prevencion/privacidad/solicitudes

**Archivo y líneas:**
app/(app)/prevencion/privacidad/solicitudes/privacy-requests-workbench.tsx:179 (`Vence {formatDate(row.dueAt)}`) y :181-187 (Gestionar, acción rápida, Retener, Completar, Rechazar, Exportar)

**Evidencia:** [código] Una solicitud `en_proceso` muestra «Gestionar» + «Retener» + «Completar» + «Rechazar» (+ «Exportar» si procede) en la misma fila; «Completar» (primario) y «Rechazar» (terminal) quedan contiguos. El plazo `Vence …` se pinta igual para vencidas, próximas y para `completada`/`rechazada` (no hay distinción de estado ni de `todayInChile()`); no existe filtro «Requiere tu atención».

**Impacto concreto:** un clic mal dirigido cierra un derecho del titular; el responsable no ve cuáles solicitudes están fuera de plazo, que es la obligación legal de este módulo.

**Corrección:** dejar sólo la acción TB3 de la etapa («Confirmar identidad», «Completar») y mover Retener/Rechazar/Exportar a `RowActions`; insignia «Vence en N d» / «Vencida hace N d» sólo si el estado está abierto; segmentado `Todos · Requiere tu atención (N)`.

**Novedad:** Nuevo (estados y derechos sí están mapeados a etiquetas: `PRIVACY_REQUEST_STATUS_META`, `PRIVACY_RIGHT_LABELS`)

**Origen:** PV2-15
