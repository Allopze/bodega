# UIUX-193 — Entradas con clases y alto propios en lugar de `Input`/`Field`: editor de ítems de la OC (28 px) y buscador por código de Seguimiento

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6587-6608._

---

#### UIUX-193 — Entradas con clases y alto propios en lugar de `Input`/`Field`: editor de ítems de la OC (28 px) y buscador por código de Seguimiento

**Severidad:** Low

**Regla incumplida:** AGENTS.md «ALWAYS use `Field`» · DESIGN.md Input/Select (alto `h-11` en móvil, `sm:34px`) · A6 («Desc. %» y similares con nombre completo)

**Rutas afectadas:** `/compras/nueva`, `/seguimiento?tab=documento`

**Archivo y líneas:**
`app/(app)/compras/oc-form-items.tsx:255-263,267-271,282-294,305-313` (`<label className="text-2xs …">` + `Input`/`SelectTrigger` con `className="h-7 …"`: cantidad, proveedor, precio unitario y «Desc. %»); `app/(app)/seguimiento/_components/document-chain-search.tsx:37-45` (`<input>` HTML con la cadena de clases de `Input` copiada, `h-11 … sm:h-10`).

**Evidencia:** [sólo estático] `h-7` anula el `h-11` móvil y el `sm:34px` del `Input`/`SelectTrigger` en los cuatro campos que Compras edita por línea (precio y cantidad son los datos críticos de la OC); las etiquetas son `text-2xs` (11 px) sin `Field`, sin `error` ni `hint` vinculados. El buscador de Seguimiento es un `<input>` suelto: cualquier ajuste del `Input` (foco, `aria-invalid`, altura) no lo alcanza, y su `placeholder` lista cuatro códigos de ejemplo que en 390 px se corta.

**Impacto concreto:** bajo en escritorio; en tableta o teléfono la edición de precios y cantidades de una OC se hace con campos de 28 px y rótulos de 11 px.

**Corrección:** `Field` + `Input` del sistema (el grid de línea puede conservar `sm:h-8`, pero no `h-7` en móvil); reemplazar el `<input>` por `Input`.

**Novedad:** Nuevo

**Origen:** ADQ-31
