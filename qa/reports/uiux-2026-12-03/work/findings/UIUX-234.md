# UIUX-234 — Para el rol mecánico, «Órdenes de trabajo» y «Registros firmados» hablan a la jefatura: filtro «Todos los mecánicos», vacíos y descripciones que no le corresponden

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7574-7601._

---

#### UIUX-234 — Para el rol mecánico, «Órdenes de trabajo» y «Registros firmados» hablan a la jefatura: filtro «Todos los mecánicos», vacíos y descripciones que no le corresponden

**Severidad:** Low

**Regla incumplida:** punto 8 del encargo (lenguaje claro para quien usa la pantalla) · A4 (vacíos en lenguaje de usuario: qué significa y qué hacer) · A5/A2 (un filtro que no puede filtrar nada no se ofrece)

**Rutas afectadas:** `/mantencion/ot`, `/mantencion/registros` (rol `mecanico`, escritorio; entra por «Control operacional › Mantención»)

**Archivo y líneas:**
`app/(app)/mantencion/ot/page.tsx:47-64,84-86`; `components/mantencion/jefatura/ot/ot-list-filters.tsx:111`; `app/(app)/mantencion/registros/page.tsx:188`

**Evidencia:** [ejecución] sesión `mecanico` (Cholguán, 1440): `/mantencion/ot?estado=asignada` muestra «No hay órdenes asignadas · Quedan las órdenes con mecánico que aún no ingresan el equipo al taller.» con el filtro «Todos los mecánicos» activo y el botón «Ver todas las abiertas»; `/mantencion/registros` muestra «Revisa, observa o anula lo que firmaron los mecánicos.» sobre pestañas «Por revisar 0 · Observados 0 · Revisados 0 · Todos» y el filtro «Todos los mecánicos y talleres». Capturas: `qa/reports/uiux-2026-12-03/MAN-mec-ot-desktop.png`, `MAN-mec-registros-desktop.png`.
```
case "asignada": return { title: "No hay órdenes asignadas", description: "Quedan las órdenes con mecánico que aún no ingresan el equipo al taller." }   // ot/page.tsx:56
description="Revisa, observa o anula lo que firmaron los mecánicos."                                                  // registros/page.tsx:188
<OptionSelect aria-label="Filtrar por mecánico" ... emptyLabel="Todos los mecánicos" ...>                           // ot-list-filters.tsx:111 (sin condición)
```
El mecánico sólo ve las OT y los registros propios (`onlyExecutes`, `view_own`): no revisa, no observa, no anula, y el filtro por mecánico no puede mostrar a nadie más.

**Impacto concreto:** la primera pantalla web que ve quien sólo ejecuta le explica la pestaña vacía en tercera persona y con vocabulario de la jefatura («las órdenes con mecánico»), le ofrece revisar/anular lo que no puede, y un filtro sin efecto; el vacío no le dice qué hacer («Tu jefatura te asigna las órdenes; llegan a la app»).

**Corrección:** `emptyCopy` y las descripciones reciben `onlyExecutes`/`canReview` y dicen «No tienes órdenes asignadas · Tu jefatura te las asigna y aparecen aquí y en la app» / «Lo que firmaste en la app»; ocultar «Todos los mecánicos» y las pestañas de revisión cuando quien mira no revisa (la regla ya existe para `solicitada`).

**Novedad:** Nuevo

**Origen:** MAN-22
