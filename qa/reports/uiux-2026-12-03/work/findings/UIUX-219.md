# UIUX-219 — Vocabulario inconsistente en «Por revisar»: «Pedidas por una persona», «anomalías/severidad» frente a «casos/gravedad»

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7191-7212._

---

#### UIUX-219 — Vocabulario inconsistente en «Por revisar»: «Pedidas por una persona», «anomalías/severidad» frente a «casos/gravedad»

**Severidad:** Low

**Regla incumplida:** A6 (consistencia de vocabulario); Checklist «terminology consistency»

**Rutas afectadas:** `/combustibles/revisar`

**Archivo y líneas:**
`lib/combustibles/inbox/types.ts:45` (`pedido: "Pedidas por una persona"`); `app/(app)/combustibles/anomalias/anomaly-empty-state.tsx:20`, `:28` («estado o severidad», «Aún no hay anomalías de combustible»); `components/combustibles/inbox/inbox-empty-state.tsx:21` («No hay pedidos de revisión»); `components/combustibles/inbox/inbox-filter-bar.tsx:81` («Filtrar por gravedad»)

**Evidencia:** [ejecución] `CMB2-revisar-desktop.png`: el segmentado dice «Cargas por decidir · 123 / Patentes sin vincular · 0 / Pedidas por una persona · 0» (femenino plural sin sustantivo: ¿pedidas qué?) y, vacío, «No hay pedidos de revisión». La pestaña dice «En seguimiento» y los casos «casos», pero el vacío sin filtros dice «anomalías» y el filtrado «severidad», mientras la barra dice «gravedad».

**Impacto concreto:** la misma cosa tiene tres nombres en una pantalla; «Pedidas por una persona» es ininteligible para quien no conoce el modelo.

**Corrección:** `pedido: "Pedidos de revisión"`; unificar «caso» y «gravedad» (y cambiar «anomalías» por «casos» en `AnomalyEmptyState`).

**Novedad:** Nuevo

**Origen:** CMB2-17
