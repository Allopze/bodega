# UIUX-240 — EPP: la brecha muestra la fecha de última entrega cruda y «—» donde el Excel dice «Nunca»; tabla sin tarjeta móvil

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7730-7751._

---

#### UIUX-240 — EPP: la brecha muestra la fecha de última entrega cruda y «—» donde el Excel dice «Nunca»; tabla sin tarjeta móvil

**Severidad:** Low

**Regla incumplida:** AGENTS.md «Date Formatting» / TB7 (`formatDate`), TB6, Método 6 (`TableRoot`)

**Rutas afectadas:** /prevencion/epp-preventivo

**Archivo y líneas:**
app/(app)/prevencion/epp-preventivo/epp-gap-list.tsx:165-176 (`{gap.lastDeliveredAt ?? "—"}`), :146-148 (`<div className="overflow-x-auto rounded-lg border …"><Table>` en vez de `TableRoot`/`DataTable`); lib/services/epp-coverage-export.ts:48 (`g.lastDeliveredAt ? formatDate(g.lastDeliveredAt) : "Nunca"`)

**Evidencia:** [sólo estático] (la BD de auditoría no tiene requisitos de EPP: `prevention_epp_requirements` = 0 filas). `lastDeliveredAt` es `string | null` (lib/prevention/epp.ts:88): se imprime ISO `AAAA-MM-DD`, y una brecha «sin entrega» muestra «—» en pantalla pero «Nunca» en el Excel.

**Impacto concreto:** en una brecha de EPP lo importante es «nunca se entregó»; la pantalla lo esconde en un guion y la fecha no sigue el formato del resto.

**Corrección:** `formatDate` y «Nunca entregado» en la celda; pasar la lista a `DataTable` con `renderMobileCard`.

**Novedad:** Nuevo

**Origen:** PV1-20
