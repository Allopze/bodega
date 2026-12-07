# UIUX-140 — Error de React en consola al abrir Fuentes de datos: «Each child in a list should have a unique key» (`CopecSyncStatus`)

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5246-5279._

---

#### UIUX-140 — Error de React en consola al abrir Fuentes de datos: «Each child in a list should have a unique key» (`CopecSyncStatus`)

**Severidad:** Low

**Regla incumplida:** Checklist «console errors»

· Checklist: «console errors»; AGENTS.md raíz (Definition of Done: «no unexplained console/network errors»)

**Rutas afectadas:** `/combustibles/fuentes`, `/combustibles/configuracion`, `/combustibles/importar` (las tres montan `CopecSyncStatus` desde `FuentesPage`)

Además (CMB1-21): `/combustibles/fuentes`

**Archivo y líneas:**
`app/(app)/combustibles/fuentes/copec-sync-status.tsx:155` (componente), `:408` (`{qualityExport}`) y `app/(app)/combustibles/fuentes/page.tsx:150-162`, `:158`

Además (CMB1-21): `app/(app)/combustibles/fuentes/copec-sync-status.tsx` (componente citado por React), `app/(app)/combustibles/fuentes/page.tsx:150-165` (el elemento pasado desde `FuentesPage`)

**Evidencia:** [ejecución] `crawl.ndjson` admin/desktop, mensaje idéntico en las 3 rutas: `error: Each child in a list should have a unique "key" prop … Check the render method of `CopecSyncStatus`. It was passed a child from FuentesPage.` Las `map` visibles del archivo (`:42`, `:355`) sí llevan `key`; el hijo sin clave es un elemento que `FuentesPage` pasa por prop (`qualityExport`, `:158`) o el fragmento `actions` (`:307-345`) y que el componente reparte dentro de una lista.

Evidencia adicional (CMB1-21): [ejecución] `crawl.ndjson` (admin, escritorio): `console: ["error: Each child in a list should have a unique \"key\" prop.%s%s See https://react.dev/link/warning-keys … Check the render method of `CopecSyncStatus`. It was passed a child from FuentesPage."]`; el indicador de Next en la captura `shots/admin-desktop/combustibles__fuentes.jpg` muestra «1 issue». No se pudo localizar la lista sin `key` por lectura (todas las `.map` de `copec-sync-status.tsx` y de `SourceRow` llevan `key`); la repetición dirigida con el componente stack de React en desarrollo la resuelve.

**Impacto concreto:** ruido de error en la consola de la pantalla principal de Combustible; indica un hijo reutilizado sin clave estable (reordenar o actualizar la corrida puede remontar el botón de exportar y perder su estado `loading`).

También (CMB1-21): ruido en el CI/E2E y, si la lista cambia de orden, estado mezclado entre filas.

**Corrección:** depurar con el stack de desarrollo y añadir `key` al elemento pasado (o evitar repartir `qualityExport` dentro de un arreglo); añadir esta consola a las comprobaciones de `e2e` de Fuentes (un `page.on('console')` que falle con «unique "key" prop»).

Variante (CMB1-21): reproducir con `npm run dev` y la pila de componentes del aviso, y dar a ese elemento una `key` estable.

**Novedad:** Nuevo

**Origen:** SCN-34, CMB1-21
