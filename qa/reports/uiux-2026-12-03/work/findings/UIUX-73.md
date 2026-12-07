# UIUX-73 — Las listas paginadas en servidor ordenan sólo la página cargada, pero la cabecera sugiere un orden global

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3617-3638._

---

#### UIUX-73 — Las listas paginadas en servidor ordenan sólo la página cargada, pero la cabecera sugiere un orden global

**Severidad:** Medium

**Regla incumplida:** Checklist: «duplicate/consistent controls» · DESIGN.md Table («aria-sort miente») · app/AGENTS.md Search architecture (`disableInternalSearch` para listas de servidor)

**Rutas afectadas:** `/solicitudes`, `/compras` (registro de OC y cola de pendientes), `/recepcion`

**Archivo y líneas:**
`app/(app)/solicitudes/request-list.tsx:43-55` (`sortable: true` en 7 columnas) + `components/ui/data-table.tsx:230-245` (el sort es `useMemo` sobre `rows`, que son sólo las filas de la página); `app/(app)/compras/oc-list.tsx:16-25`; `app/(app)/compras/pending-purchase-list.tsx:34-45`; `app/(app)/recepcion/recepcion-table.tsx:56-69`.

**Evidencia:** [sólo estático] `DataTable` ordena `filtered` (las filas recibidas) y pagina después; las tres pantallas pasan una sola página (`SOLICITUDES_PAGE_SIZE`, `ORDERS_PAGE_SIZE`, `RECEPCION_PAGE_SIZE`) y `ServerPagination` debajo, con `viewKey` que además persiste `sol_sort`/`oc_sort` en la URL. `components/ui/data-table.types.ts:81-84` documenta `disableSort` justamente porque «la tabla ordenaría solo la página cargada y contradiría el orden del servidor»; Entregas (`deliveries-table.tsx:30-44`, BOD-01) y TI (`asset-table.tsx:52`) ya lo apagaron; estas tres lo dejaron.

**Impacto concreto:** con 163 solicitudes en 7 páginas, ordenar por «Fecha» o «Código» reordena 25 filas y deja la sensación de que ese es el orden de todo; quien busca «la más antigua» o «la de mayor monto» recibe una respuesta falsa sin aviso.

**Corrección:** en la capa compartida, hacer que `DataTable` reciba `serverPaginated` (o se derive de `disableInternalSearch` + `ServerPagination`) y quite `sortable`; para las columnas que sí interesen (Fecha, Urgencia, Total) añadir `?orden=` resuelto en SQL como propone BOD-01. Mientras tanto, `sortable: false` en estas columnas.

**Novedad:** Nuevo (el mismo defecto ya se corrigió en TI: docs/audits/AUDITORIA_MODULO_TI_2026-11-08.md R13, y en Entregas BOD-01)

**Origen:** ADQ-02
