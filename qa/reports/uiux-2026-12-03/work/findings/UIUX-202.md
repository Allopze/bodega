# UIUX-202 — Código y nombre en dos columnas contiguas que enlazan a lo mismo (TB1): Inventario TI y Mesa de ayuda

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6794-6815._

---

#### UIUX-202 — Código y nombre en dos columnas contiguas que enlazan a lo mismo (TB1): Inventario TI y Mesa de ayuda

**Severidad:** Low

**Regla incumplida:** TB1 (columnas que se leen juntas van en una celda)

**Rutas afectadas:** `/ti/activos`, `/ti/tickets`

**Archivo y líneas:**
`app/(app)/ti/activos/asset-table.tsx:20-23,63-71` (columnas «Código» y «Activo» —marca/modelo y serie—); `app/(app)/ti/tickets/tickets-table.tsx:43-45,100-108` (columnas «Código» y «Asunto», ambas con `<Link href=/ti/tickets/{id}>`)

**Evidencia:** [estático] La tabla de Bajas hace lo correcto: código, marca y modelo en una celda (`ti/bajas/retirement-table.tsx:97-105`).

**Impacto concreto:** dos celdas, dos enlaces al mismo destino y una columna de ancho fijo (`w-32`) que sólo sostiene un código; el ojo tiene que unir el código con su descripción.

**Corrección:** una sola celda de identidad (código en mono arriba, marca/modelo o asunto debajo en `text-xs text-subtle`), con el otro dato en `searchKeys`.

**Novedad:** Nuevo

**Origen:** OPE-22
