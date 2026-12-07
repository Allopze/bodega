# UIUX-134 — Higiene: columnas que repiten el mismo valor en todas las filas y un ciclo vencido que la fila llama «Pendiente»

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5066-5087._

---

#### UIUX-134 — Higiene: columnas que repiten el mismo valor en todas las filas y un ciclo vencido que la fila llama «Pendiente»

**Severidad:** Medium

**Regla incumplida:** TB2 (≥ 80 % iguales no es columna), TB3 (la alerta dice qué hacer y el estado vence), TB7

**Rutas afectadas:** /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId]

**Archivo y líneas:**
app/(app)/prevencion/higiene/grupos/[groupId]/group-detail.tsx:126-127 y :138 (columna «Retirado»: `{member.leftOn ?? "—"}`); app/(app)/prevencion/higiene/programas/[programId]/program-detail.tsx:63 (`overdue` se calcula con `item.dueOn < todayInChile()`), :108-122 (columnas «Matriculado», «Vence» y «Estado», este último con `SURVEILLANCE_STATUS_LABELS[item.status]`)

**Evidencia:** [ejecución] GES-CHA-RUI-01: «Retirado» = «—» en las 6 filas (100 %). Programa PV-CHA-PREXOR: la cabecera dice «Vencidos 6», pero las 6 filas muestran «Estado: Pendiente» con «Vence 2026-11-20» (anterior al 2026-12-03); la acción «Registrar resultado» sí aparece. El estado de la fila no refleja el vencimiento que la cabecera cuenta.

**Impacto concreto:** una columna siempre vacía ocupa ancho y obliga a leer 6 guiones; quien mira sólo la tabla cree que el control está «pendiente» en plazo cuando ya incumplió el ciclo de vigilancia de salud (obligación legal).

**Corrección:** quitar «Retirado» (mostrar «Retirado el …» sólo en la fila que lo tenga, `Badge`) y «Matriculado» (sube a texto secundario); en «Estado» usar «Vencido hace N días» (`Badge` warning/danger) cuando `dueOn < todayInChile()` y el estado es `pending`/`summoned`, manteniendo «Registrar resultado» como acción TB3.

**Novedad:** Nuevo

**Origen:** PV2-31
