# UIUX-147 — `ExportDialog` usa el ícono de filtro (`Funnel`) en «Descargar» y rótulos locales en vez de `Field`

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5470-5495._

---

#### UIUX-147 — `ExportDialog` usa el ícono de filtro (`Funnel`) en «Descargar» y rótulos locales en vez de `Field`

**Severidad:** Low

**Regla incumplida:** AGENTS.md raíz («ALWAYS use `Field`…»; `EXPORT_ICON` único: DESIGN.md § Exportar, UX-08); app/(app)/AGENTS.md A6 (exportar: ícono `EXPORT_ICON`)

**Rutas afectadas:** toda pantalla con `ExportDialog` (Bodega, Entregas, Compras, Facturación…)

**Archivo y líneas:**
components/export-dialog.tsx:4 (`import { Funnel }`), 189-193 (botón «Descargar» con `<Funnel size={13}>`), 149-151 y 163-165 (`<label className="text-xs font-medium text-[var(--color-text-subtle)]">`)

**Evidencia:** [sólo estático]
```
<a href={buildUrl()} download><Funnel size={13} className="mr-1.5" />Descargar</a>
```
El disparador del diálogo sí usa `EXPORT_ICON` (línea 123); el botón que descarga lleva un embudo (ícono de «filtrar»). Los rótulos de «Faena» y «Estado» son `<label>` crudos en `text-subtle` de 12 px, no `Field`; el `Select` de estado además se nombra «Filtrar por estado» (`aria-label`), distinto del rótulo visible «Estado» (WCAG 2.5.3).

**Impacto concreto:** el ícono de la acción final no corresponde a lo que hace (descargar un Excel) y el diálogo no hereda helper/error de `Field`.

**Corrección:** `export-dialog.tsx` → `<EXPORT_ICON/>` en «Descargar», `Field label="Faena"`/`"Estado"` con `htmlFor`, y quitar el `aria-label` del `SelectTrigger` (o hacerlo coincidir con el rótulo).

**Novedad:** Nuevo

**Origen:** PRI-21
