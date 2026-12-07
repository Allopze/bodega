# UIUX-84 — «Documentos de bodega» muestra el producto sin talla y repite la clave React `productName` en el detalle del conteo

Severidad: Medium · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3880-3901._

---

#### UIUX-84 — «Documentos de bodega» muestra el producto sin talla y repite la clave React `productName` en el detalle del conteo

**Severidad:** Medium

**Regla incumplida:** Prioridad: integridad de datos / trazabilidad; consistencia con `/bodega` (`sizedName`); clave de lista única

**Rutas afectadas:** `/bodega/documentos`

**Archivo y líneas:**
`app/(app)/bodega/documentos/documents-table.tsx:98-99,128-130,181`; `lib/services/stock-documents.ts:175,206` (`product_name` crudo); `app/(app)/bodega/documentos/page.tsx:60-72` (no aplica `getProductAttributesByIds`/`formatVariantProductName`, que sí aplican `bodega/page.tsx:302-309` y la trazabilidad por trabajador)

**Evidencia:** [BD+estático] `select name,count(*) from products group by name having count(*)>1` → 42 nombres con variantes (p. ej. «Botín VFlex V81 Evalight» ×22, «Botin V-Flex Mujer Nobuck» ×13). `documents-table.tsx:128`: `<TableRow key={item.productName} …>`.

**Impacto concreto:** un ajuste, baja o conteo de una familia con tallas se lee «Botín VFlex V81 Evalight · dañado en faena» sin decir qué talla salió del stock; en el detalle de un conteo, 22 filas con el mismo nombre comparten `key` (aviso de React y filas que se re-usan mal al reordenar) y no se distingue cuál difiere.

**Corrección:** resolver el nombre con talla en el servicio (`listStockDocuments`/`getStockCountDetail` → `formatVariantProductName`) igual que el resto de Bodega, y usar `productId` como clave.

**Novedad:** Nuevo

**Origen:** OPE-08
