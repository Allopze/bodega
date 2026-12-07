# UIUX-190 — Reportes: dos de las tres distribuciones por estado no enlazan a su subconjunto, el menú de exportación usa otros rótulos de estado y omite «Completada», y la bajada habla de «datos persistidos»

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6518-6539._

---

#### UIUX-190 — Reportes: dos de las tres distribuciones por estado no enlazan a su subconjunto, el menú de exportación usa otros rótulos de estado y omite «Completada», y la bajada habla de «datos persistidos»

**Severidad:** Low

**Regla incumplida:** A1/DESIGN.md «Drill-down» (cada parte del gráfico lleva a su subconjunto) · A6 (un estado = un rótulo, `OC_STATE_META`) · test de los 5 segundos (lenguaje de usuario)

**Rutas afectadas:** `/reportes`

**Archivo y líneas:**
`app/(app)/reportes/page.tsx:205-206` (`itemItems`/`orderItems` = `statusItems(…)` sin tercer argumento `href`, a diferencia de `requestItems` en `:204`), `:217` (`description="Resumen operativo desde datos persistidos."`); `app/(app)/reportes/reports-export-menu.tsx:29-38,48-58` (estados de «Gasto por faena» y «OC por estado»: «Recibida», «Cancelada», «Recibida oficina», sin `closed`, `partially_*`) frente a `components/states/state-badge.tsx:161-170` («Recibido en faena», «Anulada», «Recibido en oficina», «Completada»).

**Evidencia:** [sólo estático] En la base de auditoría 111 de las 141 OC están `closed` («Completada»): ese estado no existe en el selector del diálogo de exportación, así que no se puede exportar «sólo completadas»; los tres rótulos que sí existen difieren de los de la pantalla. «Solicitudes por estado» enlaza cada fila a `/solicitudes?estado=…`; «Ítems por estado» y «OC por estado» son listas sin enlace.

**Impacto concreto:** se ve «OC por estado: Completada 111» y no se puede hacer clic para ver cuáles; el archivo exportado «Recibida» corresponde a «Recibido en faena» en la plataforma.

**Corrección:** pasar `href` a `statusItems` para ítems (`/seguimiento?estado=`) y OC (`/recepcion?estado=` para las recibidas); construir las opciones del diálogo desde `OC_STATE_META` (incluir `closed`, `partially_*`); una bajada como «Cuántas solicitudes, órdenes y recepciones hay y cuánto falta por abastecer».

**Novedad:** Nuevo

**Origen:** ADQ-26
