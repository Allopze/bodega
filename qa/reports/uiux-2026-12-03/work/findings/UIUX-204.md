# UIUX-204 — «Costo por contrato»: una tabla por faena con la cabecera repetida y columnas que no se alinean entre tablas

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6840-6861._

---

#### UIUX-204 — «Costo por contrato»: una tabla por faena con la cabecera repetida y columnas que no se alinean entre tablas

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Table / DataTable» y el precedente del propio repo (`stock-table.tsx:529-531`: «Una sola `<table>` para todas las faenas: con una por faena, cada una calculaba sus anchos `auto` por separado y las cantidades quedaban desalineadas entre grupos»)

**Rutas afectadas:** `/control-operacional`

**Archivo y líneas:**
`app/(app)/control-operacional/contract-cost-section.tsx:94-121` (un `<TableRoot><Table>` con `<TableHeader>` por cada faena)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/OPE-co-desktop.png`: «Mandante» arranca en x=533 en la primera tabla y en x=591 en la segunda; «Equipos», «Combustible» y «Compras» también se corren ~35 px. El crawl cuenta 10 tablas con la misma cabecera (`Contrato|Mandante|Equipos|Combustible|Compras|Total`) antes de «Vehículos y estado operacional», que es la lista de la página.

**Impacto concreto:** dos tablas seguidas con el mismo encabezado cuyas cifras no caen bajo la misma columna impiden comparar contratos entre faenas; la lista de vehículos queda más de dos pantallas abajo.

**Corrección:** una sola `<table>` con fila de agrupación por faena (como `StockTable`) y `colgroup` con anchos fijos; plegar por faena.

**Novedad:** Nuevo

**Origen:** OPE-25
