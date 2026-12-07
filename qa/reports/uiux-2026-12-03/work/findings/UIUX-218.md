# UIUX-218 — Registrar movimiento de estanque: error sin `role="alert"`, hora por defecto del navegador y ornamento sobre el título

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7168-7189._

---

#### UIUX-218 — Registrar movimiento de estanque: error sin `role="alert"`, hora por defecto del navegador y ornamento sobre el título

**Severidad:** Low

**Regla incumplida:** Checklist «mutation success/error feedback», AGENTS.md «Date Formatting» (hora de Chile), DESIGN.md (sin rótulos decorativos)

**Rutas afectadas:** `/combustibles/cuadratura/estanques`

**Archivo y líneas:**
`app/(app)/combustibles/cuadratura/estanques/cycle-workbench.tsx:60`, `:75`, `:54`

**Evidencia:** `{state.message && !state.ok && <p className="flex gap-2 text-sm text-[var(--color-danger)]"><WarningCircle size={18} />{state.message}</p>}` (sin `role="alert"`, ícono sin `aria-hidden`; los demás diálogos del módulo usan `role="alert"`). `defaultValue={toLocalInputValue(new Date())}` formatea con la zona del navegador (`lib/utils.ts:724-727`) y la acción interpreta ese texto como hora de Chile (`cuadratura/estanques/actions.ts:23-26`). `<p className="text-eyebrow">Estanques</p>` sobre el título del diálogo.

**Impacto concreto:** quien usa lector de pantalla no oye el rechazo («Selecciona un estanque…»); una persona con el equipo en otra zona horaria registra el movimiento con la hora corrida; el rótulo repite el contexto.

**Corrección:** `role="alert"` (o `Callout tone="danger"`) con ícono decorativo; la hora actual de Chile desde un helper de `lib/utils` (hay `todayInChile`) en vez de `new Date()` local; quitar el eyebrow.

**Novedad:** Nuevo

**Origen:** CMB2-14
