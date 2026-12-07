# UIUX-247 — Tarjeta de evaluación SST del trabajador: píldora de estado semanal hecha a mano, «Desb.» sin título y miga que apunta al Inicio de Prevención

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7891-7912._

---

#### UIUX-247 — Tarjeta de evaluación SST del trabajador: píldora de estado semanal hecha a mano, «Desb.» sin título y miga que apunta al Inicio de Prevención

**Severidad:** Low

**Regla incumplida:** A6 (estados con `Badge`; abreviaturas con `title`), Método 6

**Rutas afectadas:** /prevencion/trabajador/[workerId]

**Archivo y líneas:**
app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-card.tsx:103-118 (`<span className="inline-block px-1.5 py-0.5 rounded-full text-2xs … ${statusColor}">` con `text-[var(--color-success)]` y `bg-[var(--color-border)]`), :119-121 («Desb. {fecha}»); app/(app)/prevencion/trabajador/[workerId]/page.tsx:113 (`{ label: "Evaluaciones SST", href: "/prevencion" }`), :59-61 (`redirect("/prevencion")` sin aviso cuando el trabajador no existe)

**Evidencia:** [sólo estático] (captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__trabajador__wrk-20-928-485-5.jpg). Las tres semanas de acompañamiento usan tres combinaciones de color propias en lugar de `MetaBadge`; «Evaluaciones SST» enlaza a `/prevencion` mientras el ítem de menú homónimo va a `/prevencion/evaluaciones`.

**Impacto concreto:** inconsistencia visual y de navegación menor; un enlace roto de un trabajador borrado devuelve a otra pantalla sin explicación.

**Corrección:** `MetaBadge`; «Desbloqueo» completo; migas hacia `/prevencion/evaluaciones`; `notFound()` o aviso en vez de `redirect` silencioso.

**Novedad:** Nuevo

**Origen:** PV1-31
