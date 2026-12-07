# UIUX-48 — El buscador por URL (`FilterSearchInput`, 25 pantallas) y la búsqueda de `DataTable` pisan los 16 px móviles de `Input` con `text-xs`

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2987-3011._

---

#### UIUX-48 — El buscador por URL (`FilterSearchInput`, 25 pantallas) y la búsqueda de `DataTable` pisan los 16 px móviles de `Input` con `text-xs`

**Severidad:** Medium

**Regla incumplida:** components/ui/input.tsx:28-35 (comentario: «iOS Safari hace zoom automático al enfocar un input con font-size menor a 16px (rompe el layout en mobile)»); DESIGN.md § Input/Select/Textarea; components/AGENTS.md (arreglar en la capa correcta)

**Rutas afectadas:** `/solicitudes` (verificada a 390 px), y todas las que usan `FilterSearchInput`: `/aprobaciones`, `/compras`, `/recepcion`, `/pendientes`, `/entregas`, `/bodega`, `/bodega/guias`, `/bodega/documentos`, `/soporte`, `/ti/tickets`, `/ti/activos`, `/combustibles/cargas`, `/combustibles/pagos`, `/mantencion/ot|registros|equipos|notas-pedido` (lista por `grep -rl FilterSearchInput`, 25 archivos); `DataTable` con búsqueda explícita (`data-table.tsx:312`)

**Archivo y líneas:**
components/ui/filter-search-input.tsx:35 (`className = "h-11 sm:h-8 w-full sm:w-64 pl-8 text-xs"`); components/ui/data-table.tsx:312 (`className="h-11 text-xs sm:h-8 sm:max-w-xs"`); app/(app)/combustibles/cargas/cargas-filters.tsx:117

**Evidencia:** [ejecución] `/solicitudes` a 390×844: `SMALLFONTINPUTS [{"t":"search","fs":12,"n":"Buscar"}]` (el único campo de texto visible mide 12 px; `Input` base trae `text-[1rem] sm:text-xs`, y `twMerge` deja ganar el `text-xs` local).
```
className = "h-11 sm:h-8 w-full sm:w-64 pl-8 text-xs",   // filter-search-input.tsx:35
```

**Impacto concreto:** al tocar el buscador en un iPhone el navegador amplía la página y descuadra el layout (el defecto que el propio `Input` documenta); es el campo de búsqueda de las listas más usadas en terreno (Solicitudes, Bodega, Entregas, Recepción).

**Corrección:** en `filter-search-input.tsx` y `data-table.tsx` usar `text-[1rem] sm:text-xs` (o quitar la clase y dejar el tamaño base de `Input`); en `input.tsx` mover el tamaño de fuente fuera del alcance de `className` (p. ej. variante `size`) para que un override local no pueda volver a romperlo; revisar los otros `<Input className="… text-xs|text-sm">` de la lista (`grep`: cargas-filters, rule-form, legal-requirements-workbench…).

**Novedad:** Nuevo

**Origen:** PRI-08
