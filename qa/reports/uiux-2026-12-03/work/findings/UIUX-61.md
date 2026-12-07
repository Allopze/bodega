# UIUX-61 — Catálogo de estanques: el estado se cambia con una acción que descarta su resultado (sin pendiente, sin éxito/error, sin confirmación)

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3341-3362._

---

#### UIUX-61 — Catálogo de estanques: el estado se cambia con una acción que descarta su resultado (sin pendiente, sin éxito/error, sin confirmación)

**Severidad:** Medium

**Regla incumplida:** Checklist «mutation success/error feedback» y «loading feedback»; AGENTS.md §Form pattern (el resultado se muestra); TB2 (estado en columna con texto plano en vez de `Badge`)

**Rutas afectadas:** `/admin/flota-catalogos/estanques-combustible`

**Archivo y líneas:**
`app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:59` (`onClick={async () => { await setFuelStorageLocationStatusAction(row.id, !row.isActive) }}`); la acción devuelve `{ok:false, message}` ante falta de permiso o fallo (`…/actions.ts:58-74`)

**Evidencia:** [sólo estático] Escaneo AST de `onClick/onChange` `async` en JSX: 8 en el repo, 3 sin manejo del resultado; éste es el único que además cambia el estado de un maestro.

**Impacto concreto:** si el usuario no tiene `admin:fleet_catalog` o la actualización falla, el botón no hace nada visible; si funciona, tampoco hay aviso. Desactivar un estanque (que deja de ofrecerse en recepciones/entregas) ocurre sin pedir confirmación.

**Corrección:** `useOperation` con `toast`/`message`, `loading` en el botón y `ConfirmDialog` al desactivar; la columna Estado con `StateBadge`.

**Novedad:** Nuevo

**Origen:** SCN-26
