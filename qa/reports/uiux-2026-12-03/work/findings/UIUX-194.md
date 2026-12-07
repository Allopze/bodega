# UIUX-194 — A5 en el tablero: «Pendiente de recepción», «Por aprobar» e «Incidentes abiertos» están en el Resumen y otra vez en la vista de su dominio

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6610-6631._

---

#### UIUX-194 — A5 en el tablero: «Pendiente de recepción», «Por aprobar» e «Incidentes abiertos» están en el Resumen y otra vez en la vista de su dominio

**Severidad:** Low

**Regla incumplida:** A5 + app/(app)/AGENTS.md A1 (excepción del tablero): «**A5 sigue rigiendo**: una cifra no puede estar en dos vistas del tablero, ni dos veces en la misma»

**Rutas afectadas:** `/dashboard` (vistas Resumen, Adquisiciones, Prevención)

**Archivo y líneas:**
`app/(app)/dashboard/views/resumen-view.tsx:515-518` («Pendiente de recepción» = `orders_pending_receipt`), `:580` (alerta «N ítems esperan aprobación» = `pending_approvals`), `:524-527` («Incidentes abiertos») frente a `app/(app)/dashboard/sections/acquisitions-section.tsx:82-84` (tile «Pendiente de recepción», misma métrica) y `:88` (tile «Por aprobar», misma cifra: el comentario de `:37-43` dice «la misma cifra que la alerta del Resumen») y `app/(app)/dashboard/sections/prevention-section.tsx:178-180` (tile «Incidentes abiertos», mismo destino `/prevencion/incidentes?status=open`).

**Evidencia:** [ejecución] `shots/admin-desktop/dashboard.jpg` (Resumen): «Pendiente de recepción 22», «Incidentes abiertos 24» e «Ítems esperan aprobación 19» a la vista; las tres métricas se leen de las mismas consultas (`getDashboardData`) en las vistas Adquisiciones y Prevención. [sólo estático] el código citado.

**Impacto concreto:** bajo: el Resumen es por definición un resumen de los dominios; pero la regla declarada para el tablero prohíbe repetir la cifra entre vistas, y dos tiles con el mismo número y distinto nombre («Por aprobar» vs «Ítems esperan aprobación») hacen dudar si miden lo mismo.

**Corrección:** dejar en el Resumen sólo la alerta («Hoy») y quitar el tile del Resumen, o en la vista de dominio sustituir el tile repetido por la cifra que el Resumen no trae (p. ej. antigüedad de las aprobaciones, `ApprovalAgeChart`); unificar el rótulo («Ítems por aprobar»).

**Novedad:** Nuevo

**Origen:** ADQ-32
