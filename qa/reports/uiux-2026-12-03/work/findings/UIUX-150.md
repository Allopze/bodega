# UIUX-150 — Estados compartidos silenciosos: la carga de `DataTable`, el cambio de página y el error de ruta no se anuncian

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5554-5575._

---

#### UIUX-150 — Estados compartidos silenciosos: la carga de `DataTable`, el cambio de página y el error de ruta no se anuncian

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 4.1.3 Mensajes de estado (AA); DESIGN.md § Estados de UI («Carga parcial: Skeleton / loading en DataTable»; «Error: causa + reintentar»); ya cubierto en `SkeletonPage` (`role="status"`, UI-TRV-3)

**Rutas afectadas:** toda tabla (`DataTable`), toda paginación cliente, cualquier ruta que caiga en `app/(app)/error.tsx`

**Archivo y líneas:**
components/ui/data-table.tsx:426-433 y 463-466 (skeleton sin `aria-busy` ni texto); components/ui/pagination.tsx:34-41 (`<div>`, no `<nav>`; sin región viva para «21 – 40 de 163») frente a components/ui/server-pagination.tsx:17-20 (`<nav aria-label="Paginación">`); app/(app)/error.tsx:23-44 (`EmptyState as="h1"` sin `role="alert"` ni foco)

**Evidencia:** [sólo estático] `grep -n "aria-busy\|role=\"status\"" components/ui/data-table.tsx components/ui/pagination.tsx components/ui/empty-state.tsx "app/(app)/error.tsx"` → vacío. El `EmptyState` de «Sin resultados» (cuando el filtro del TopBar vacía la tabla) tampoco se anuncia. `error.tsx` además pasa `icon={<Warning size={24} />}` a una prop que ya no se pinta.

**Impacto concreto:** con lector de pantalla, filtrar una tabla, paginar o llegar a «Algo salió mal» no produce ningún anuncio, y el foco se queda en un control que desapareció (queda en `body`).

**Corrección:** `DataTable`: `aria-busy={loading}` en el contenedor y un `<span className="sr-only" role="status">` con «Cargando…», `role="status"` en el contador de filas/`EmptyState`; `pagination.tsx`: `<nav aria-label="Paginación">` y `aria-live="polite"` en el rango; `error.tsx`: `role="alert"` y enfocar el título al montar.

**Novedad:** Nuevo

**Origen:** PRI-24
