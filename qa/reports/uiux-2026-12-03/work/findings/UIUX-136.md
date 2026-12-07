# UIUX-136 — Mapa de riesgos: marcadores de 16 px dentro de un `role="button"` y nivel de riesgo sólo por color, sin leyenda

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5112-5133._

---

#### UIUX-136 — Mapa de riesgos: marcadores de 16 px dentro de un `role="button"` y nivel de riesgo sólo por color, sin leyenda

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 4.1.2 (axe `nested-interactive`), 2.5.8 (blanco ≥ 24 px; 44 px en móvil según DESIGN.md), 1.4.1 (uso del color); DESIGN.md § Gráficos («Estado ≠ categoría», leyenda)

**Rutas afectadas:** /prevencion/cgrd/mapa

**Archivo y líneas:**
app/(app)/prevencion/cgrd/mapa/risk-map-panel.tsx:147-154 (contenedor `role="button"` con `tabIndex` y `onClick` cuando `canEdit`) y :169-177 (cada marcador es un `<button className="absolute size-4 …" style={{ backgroundColor: riskLevelColor(…) }}>`); lib/prevention/risk-levels.ts:61-64

**Evidencia:** [código] el contenedor es `role="button"` (con `aria-label` que invita a hacer clic para ubicar un marcador) y contiene botones hijos: los hijos de un `role=button` son presentacionales, así que lector de pantalla y teclado no alcanzan los marcadores como controles independientes; cada marcador mide 16×16 px. No hay leyenda visible del color (`riskLevelColor`); el nivel sólo está en `aria-label`/`title` (tooltip al pasar el puntero).

**Impacto concreto:** en un teléfono (o con baja visión) es imposible tocar un marcador concreto cuando hay varios cercanos; quien ve el plano no sabe qué color es «Importante» o «Intolerable» sin pasar el mouse por cada punto.

**Corrección:** contenedor `div` con un botón explícito «Agregar marcador» (y el clic sobre el plano como atajo de puntero), marcadores `size-6` (≥ 24 px, 44 px con zona de toque) con forma además de color (círculo/triángulo/cuadrado por nivel) y una leyenda `RiskLevelLegend` bajo el plano.

**Novedad:** Nuevo

**Origen:** PV2-34
