# UIUX-89 — Interruptor «Activa» de las reglas de detección: sin manejo de fallo de red (queda bloqueado mostrando un estado que no se guardó) y sin confirmación

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3995-4016._

---

#### UIUX-89 — Interruptor «Activa» de las reglas de detección: sin manejo de fallo de red (queda bloqueado mostrando un estado que no se guardó) y sin confirmación

**Severidad:** Medium

**Regla incumplida:** Checklist: «mutation success/error feedback» y «destructive-action confirmation»; Prioridad: integridad de datos; `useOperation` (AGENTS.md, patrón de formularios)

**Rutas afectadas:** `/combustibles/ajustes/reglas` (también `/combustibles/anomalias/reglas` por redirección)

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/reglas/rule-catalog.tsx:34-44` (función `toggle` con `await` sin `try/finally`), `:85` (`Switch`)

**Evidencia:** [sólo estático — el servidor de pruebas :3180 se cayó antes de poder abortar la Server Action desde el navegador] el código hace `setPendingId(row.id); setShown(...next); const result = await setAnomalyRuleStatusAction(...)` y recién después `setPendingId(null)`. `useOperation` (`lib/hooks/use-operation.ts:92-107`) existe justamente para capturar la excepción de red; esta función la saltea. Si la Server Action no llega al servidor, la promesa rechaza: no se ejecuta `setPendingId(null)` ni el rollback de `shown`.

**Impacto concreto:** el supervisor desactiva una regla en una faena con mala señal; el interruptor queda deshabilitado y mostrando «inactiva» aunque el servidor nunca lo recibió (hasta recargar), y la regla sigue abriendo —o dejando de abrir— casos sin que nadie lo sepa. Además desactivar una regla de detección no pide confirmación ni motivo (ver CMB1-04).

**Corrección:** reemplazar el manejador manual por `useOperation({ feedback: "toast" })` (`run(() => setAnomalyRuleStatusAction(...), undefined, rollback)`), como ya hacen `mandantes-table.tsx` y `equipment-families-table.tsx`; desactivar (no activar) pasa por `ConfirmDialog`.

**Novedad:** Nuevo

**Origen:** CMB1-03
