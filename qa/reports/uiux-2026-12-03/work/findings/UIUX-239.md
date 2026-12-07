# UIUX-239 — Capacitación: cada tarjeta repite las mismas tres líneas («0 evidencias activas», «Requiere registro del prevencionista de faena», «Dirigido a todo el personal») y las páginas miden ~3.600 px

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7707-7728._

---

#### UIUX-239 — Capacitación: cada tarjeta repite las mismas tres líneas («0 evidencias activas», «Requiere registro del prevencionista de faena», «Dirigido a todo el personal») y las páginas miden ~3.600 px

**Severidad:** Low

**Regla incumplida:** TB2 (lo que se repite en casi todas las filas no es columna), TB6 (tarjeta = identidad + señal + dos datos), A2/DESIGN (controles sin eyebrow encima)

**Rutas afectadas:** /prevencion/capacitacion

**Archivo y líneas:**
app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:126-133 (texto de evidencias), :513 (`<span>Requiere registro del prevencionista de faena</span>`), :232 (`<Field label="Faena">` con rótulo encima del Select)

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__capacitacion.jpg: 12 de 12 tarjetas visibles con el mismo pie «0 evidencias activas / Requiere registro del prevencionista de faena»; los títulos largos de «charlas 1 a 5 de 5» son idénticos entre faenas; tarjetas de ~180 px cada una (en 3.200 px de captura caben 12). Las pestañas con contador (Pendientes 3328 · Hechas 597 · No hechas 0 · No aplican 0 · Todas 3925) cumplen A5.

**Impacto concreto:** lo que distingue una tarjeta de otra (faena, mes/semana, N° de charla) queda en una línea gris entre bloques idénticos; el prevencionista recorre 3.300 pendientes sin filtro por mes ni por actividad (sólo faena y texto).

**Corrección:** mostrar el pie sólo cuando el usuario NO puede registrar (o una vez por lista) y el contador de evidencias sólo cuando > 0; agrupar por actividad y semana; filtro «Requiere tu atención» (TB5) con el alcance del usuario.

**Novedad:** Nuevo

**Origen:** PV1-17
