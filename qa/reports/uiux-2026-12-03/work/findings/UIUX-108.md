# UIUX-108 — En Equipos a 1440 px la columna de acciones («Crear OT» / «Ver OT-…») queda cortada 57 px, y la que la empuja, «Estimación GPS», trae «—» en 48 de 50 filas

Severidad: Medium · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4451-4477._

---

#### UIUX-108 — En Equipos a 1440 px la columna de acciones («Crear OT» / «Ver OT-…») queda cortada 57 px, y la que la empuja, «Estimación GPS», trae «—» en 48 de 50 filas

**Severidad:** Medium

**Regla incumplida:** TB2 (valor repetido ≥ 80 % no es columna) · A1/checklist «responsive overflow and clipping» · DESIGN.md § Table («Primero intenta que las columnas quepan»; `scrollHint` apagado por defecto)

**Rutas afectadas:** `/mantencion/equipos` (admin, 1440×900, menú abierto). Misma tabla en el teléfono: la tarjeta (ver MAN-06).

**Archivo y líneas:**
`components/mantencion/jefatura/equipos/equipment-table.tsx:156-163,237,242,296-300`; `lib/services/mantencion/equipment-list.ts` (`gpsState`)

**Evidencia:** [ejecución] `scrollWidth − clientWidth` del contenedor «Equipos de mantención» = 57 px con `clientWidth` 1126 (el pozo mide 1.126 px útiles a 1440). Captura: `qa/reports/uiux-2026-12-03/MAN-equipos-desktop.png`: la última columna muestra «Cre…» y «Ver OT-HOR-…» cortados. Recuento de la columna «Estimación GPS» en las 50 filas visibles: 48 con «—» (96 %).
```
const showGps = canViewGps && visible.some((row) => row.gpsState !== null)       // :156: basta UNA fila con dato para dibujar la columna entera
<TableRoot aria-label="Equipos de mantención" className="hidden md:block">          // :237: sin `scrollHint`
{showActions && <TableHead><span className="sr-only">Acciones</span></TableHead>}    // :242: la acción de la fila es la última columna
```

**Impacto concreto:** «Crear OT» es la acción de fila que agregó `666ff4ae7` para ir de «Mantenciones vencidas» del Panel a la orden, y a la resolución de referencia queda recortada y sin pista de que hay más a la derecha; para llegar a ella hay que desplazar la tabla de lado. La columna que la empuja casi no informa: 2 de 50 equipos tienen estimación GPS.

**Corrección:** (1) `showGps` sólo si ≥ 20 % de las filas tienen dato (TB2) y, si no, mostrar la estimación como un aviso junto al estado de las pocas filas que la tienen; (2) `scrollHint` en este `TableRoot` como respaldo; (3) la acción de la fila va junto a la identidad o antes de «Estado de mantención», no al final de ocho columnas.

**Novedad:** Nuevo (el recorte de tablas a 1440 px lo trató `66b0a8bfd`, antes de que Equipos ganara la columna «Acciones»)

**Origen:** MAN-15
