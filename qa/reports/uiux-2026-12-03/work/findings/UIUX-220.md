# UIUX-220 — Decidir cargas en lote no dice qué significa «Cuentan / No cuentan»

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7214-7235._

---

#### UIUX-220 — Decidir cargas en lote no dice qué significa «Cuentan / No cuentan»

**Severidad:** Low

**Regla incumplida:** Checklist (acción con consecuencia dicha en palabras); coherencia con la decisión individual

**Rutas afectadas:** `/combustibles/revisar` (Por decidir con cargas seleccionadas)

**Archivo y líneas:**
`components/combustibles/inbox/bulk-decide-bar.tsx:53-57`; comparar con `components/combustibles/inbox/decide-load-buttons.tsx:74-75` (cada opción trae `copy.yesEffect`/`copy.noEffect`) y `inbox-detail-sheet.tsx:28-30` (`EFFECT`: «Mientras nadie decide, sus litros cuentan, pero no entra a los promedios del equipo»)

**Evidencia:** [sólo estático] la barra ofrece «Cuentan» / «No cuentan» y una nota única; sólo el pie aclara el caso «duplicada». La hoja individual sí explica el efecto de cada botón y la consecuencia de no decidir. No se pide confirmación a propósito (decisión de producto: decidir es rutina y se deshace desde «Decididas»).

**Impacto concreto:** quien decide 20 cargas de una vez con una sola nota no ve que «No cuentan» las saca de los promedios de rendimiento de sus equipos.

**Corrección:** una línea fija bajo los botones con el efecto («Cuentan: entran a los promedios del equipo · No cuentan: quedan fuera. Se puede deshacer en Decididas»), reutilizando `decisionCopyFor`. Sin diálogo adicional.

**Novedad:** Nuevo

**Origen:** CMB2-18
