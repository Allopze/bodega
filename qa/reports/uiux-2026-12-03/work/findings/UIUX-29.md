# UIUX-29 — Los bloques de tiles de métricas están reimplementados a mano en 11 pantallas de Prevención y se desvían de A1/DESIGN

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2282-2315._

---

#### UIUX-29 — Los bloques de tiles de métricas están reimplementados a mano en 11 pantallas de Prevención y se desvían de A1/DESIGN

**Severidad:** Medium

**Regla incumplida:** A1 (tile accionable, nunca «0» pelado), A5, DESIGN.md § Tipografía («cifra como número, palabra con valueKind text; cifras en mono tabular; pesos 400–600»), components/AGENTS.md; `KpiCard`/`SummaryBar` son los primitivos

· A5; components/AGENTS.md («fix at the correct layer»); Método 6

**Rutas afectadas:** /prevencion/capa, /prevencion/cphs, …/programa, …/certificacion, /prevencion/emergencias, /prevencion/faenas, /prevencion/higiene, /prevencion/incidentes, /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/requisitos-legales

Además (PV1-16): /prevencion/constancias, /prevencion/pdtp/obligaciones, /prevencion/permisos (ver PV1-11 para Permisos)

**Archivo y líneas:**
capa/capa-list.tsx:141; cphs/committee-list.tsx:96-105; cphs/[committeeId]/programa/program-panel.tsx:145; cphs/[committeeId]/certificacion/certification-panel.tsx:117; emergencias/emergency-list.tsx:143; faenas/worksite-organization-list.tsx:49-60; higiene/hygiene-dashboard.tsx:121; incidentes/incident-list.tsx:109; indicadores/canonical-indicators-dashboard.tsx:99; indicadores-material-ambiental/material-environmental-dashboard.tsx:91-116; requisitos-legales/legal-requirements-workbench.tsx:57 (todas `grid grid-cols-2 overflow-hidden border-y …` + `<button>`/`<div>` a mano)

Además (PV1-16): app/(app)/prevencion/constancias/constancias-workbench.tsx:66-92 (tiles «Pendientes/Vencidas» y Select «Estado» con «Todas las deudas / Pendientes / Vencidas»), :34-37 (filtros en `useState`, no en la URL); app/(app)/prevencion/permisos/work-permit-list.tsx:129-143; app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:106-108

**Evidencia:** [código] Desvíos concretos: (a) `committee-list.tsx:96-105` y `material-environmental-dashboard.tsx:91-116` son `<div>` sin enlace ni `onClick`: ninguna de las 8 cifras es accionable (A1), y en material-ambiental «Total eventos» es la suma de los otros tres tiles (A5); (b) `worksite-organization-list.tsx:49-56` pasa palabras («Ninguna», «Sin brechas», «Vigentes») en `font-mono text-xl`: la cifra-palabra que DESIGN.md prohíbe («con estilo de cifra se leía como un número roto»); (c) [ejecución] `legal-requirements-workbench.tsx:57`: las cifras son `<strong className="block text-xl">` (computado: Myriad sans, peso 600, sin `font-mono tabular-nums`), los bordes `border-y`/`border-r` no llevan clase de color y computan `lab(5.2 0.5 0.0)` —el color del texto, casi negro— en vez de `--color-border`; y 3 de los 4 tiles son anclas muertas: `href="#aplicabilidad"` (×2) y `href="#brechas"` apuntan a ids que no existen en el DOM mientras su pestaña de Radix está inactiva (`document.getElementById(...)` → `null`), así que pulsarlos no hace nada (A1: cada tile accionable); (d) tiles con «0» pelado: «Sin límite declarado 0» en Higiene (`PV2-higiene-desktop.png`) y «Fatal o grave 0 · Operación suspendida» en Incidentes (`PV2-incidentes-desktop.png`; el subtítulo describe una condición que el 0 contradice). La regla ESLint `local/no-string-kpi-value` sólo vigila `KpiCard`/`SummaryBar`, no estos tiles.

Evidencia adicional (PV1-16): [sólo estático] mismo bloque de clases `border-r … aria-pressed:bg-[var(--color-primary-tint)]` copiado en tres archivos; en Constancias el Select de estado repite exactamente los dos tiles. `/prevencion/constancias` además muestra `EmptyState title="No hay un programa activo"` sin botón (constancias-workbench.tsx:62-64).

**Impacto concreto:** cada pantalla de Prevención resuelve distinto la misma tira (peso, fuente, borde, accionabilidad); el usuario no puede predecir si un número se puede pulsar.

También (PV1-16): tres implementaciones de la misma tira filtrable que ya existe como `SummaryBar` con `href`/`onClick`; el estado de Constancias no sobrevive a recargar ni a «atrás».

**Corrección:** un único componente (`SummaryBar`/`KpiCard surface="flat"` con `href`/`onClick`, `valueKind="text"` para palabras) y sustituir los 11 bloques; en requisitos legales sustituir las anclas por `?tab=aplicabilidad|brechas` y poner `border-[var(--color-border)]`.

Variante (PV1-16): una variante filtrable de `SummaryBar` (o `StageTabs` con contador) y filtros en la URL (`useUrlFilters`); en el estado vacío de Constancias, CTA al programa en borrador (PV1-02).

**Novedad:** Nuevo

**Origen:** PV2-13, PV1-16
