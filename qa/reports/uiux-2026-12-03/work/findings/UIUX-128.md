# UIUX-128 — Emergencias: la paginación recarga la página completa y el inventario de equipos vencidos no lleva a ningún lado

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4928-4949._

---

#### UIUX-128 — Emergencias: la paginación recarga la página completa y el inventario de equipos vencidos no lleva a ningún lado

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md «Navigation and scroll preservation» (paginación = `router.replace` + `scroll:false`); A1/TB3 (un número que no cambia ninguna decisión, o la cifra sin acción)

**Rutas afectadas:** /prevencion/emergencias

**Archivo y líneas:**
app/(app)/prevencion/emergencias/emergency-list.tsx:93-97 (`window.location.search = params.toString()`) y :127-134 + :160-171 (franja «Inventario de emergencia»)

**Evidencia:** [código] `navigatePlansPage` asigna `window.location.search`: navegación de documento completa (pierde scroll, estado de las pestañas y el estado del TopBar). La franja muestra «Equipos / Vencidos / Inspección atrasada / Fuera de servicio» como `<dl>` de texto; el comentario del archivo admite que «no filtra ninguna de las dos pestañas» y «los vencimientos llegan a la bandeja».

**Impacto concreto:** el único lugar que cuenta extintores vencidos de la faena no deja abrir cuáles son; el supervisor tiene que adivinar en qué plan está cada equipo. Paginar parpadea la pantalla entera.

**Corrección:** `router.replace(\`?${params}\`, { scroll: false })` (como `capa-list.tsx`); convertir «Vencidos» e «Inspección atrasada» en enlaces a la lista de recursos por plan con el filtro (o a la fila de «Atención requerida» de la portada).

**Novedad:** Nuevo

**Origen:** PV2-14
