# UIUX-178 — Factura: el bloque de montos pone `<dt>/<dd>` dentro de un `<div>` (axe `dlitem`, serious, 8 nodos)

Severidad: Low · Área: Medición de ejecución del agente principal

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6242-6263._

---

#### UIUX-178 — Factura: el bloque de montos pone `<dt>/<dd>` dentro de un `<div>` (axe `dlitem`, serious, 8 nodos)

**Severidad:** Low

**Regla incumplida:** WCAG 1.3.1 Información y relaciones (A); checklist de accesibilidad de `app/(app)/AGENTS.md`

**Rutas afectadas:** `/facturacion/facturas/[id]`

**Archivo y líneas:**
`app/(app)/facturacion/facturas/[id]/page.tsx:143` (`<div className="mt-4 grid … sm:grid-cols-4">` que contiene los `<Amount>`); `:508-520` (`Amount` devuelve `<div><dt/><dd/></div>`); el bloque de detalle de la línea 127 sí es un `<dl>`

**Evidencia:** [ejecución] axe en escritorio y móvil sobre `/facturacion/facturas/[id]`: `dlitem` (serious), 8 nodos, objetivos `.sm\:grid-cols-4 > div:nth-child(1) > dt` y `… > .tabular-nums`.

**Impacto concreto:** el lector de pantalla no anuncia una lista de definiciones ni asocia cada etiqueta con su monto: justo las cifras de la factura son lo que el contador necesita oír completas.

**Corrección:** cambiar el `<div>` de la línea 143 por `<dl>` (los `<div>` hijos con `dt`/`dd` son válidos dentro de `dl`) y cubrir la ruta con una prueba axe que incluya `dlitem`.

**Novedad:** Nuevo

**Origen:** PRC-06
