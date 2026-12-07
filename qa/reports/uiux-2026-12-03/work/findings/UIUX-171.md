# UIUX-171 — Spinners propios y no `loading` de `Button`

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6074-6095._

---

#### UIUX-171 — Spinners propios y no `loading` de `Button`

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Estados de UI («Loading button: `loading` en `<Button>`»)

**Rutas afectadas:** `/compras/[id]` (facturas), `/combustibles/consumo` (filtros), `/bodega` (movimiento), `/tae` (pública), `/combustibles/cargas/registrar`

**Archivo y líneas:**
`app/(app)/compras/[id]/invoices-section.tsx:894` (`animate-spin … border-t-transparent`), `app/(app)/combustibles/consumption-filters.tsx:130` (`SpinnerGap`), `app/(app)/bodega/movement-sheet.tsx:315` (`Spinner`), `app/(public)/tae/tae-form.tsx:161`, `app/(public)/tae/access/[accessToken]/access-activation.tsx:136`, `components/combustibles/field-load/field-load-wizard.tsx:336`

**Evidencia:** [sólo estático] `rg 'animate-spin'` → 17 usos; 3 son hijos de `Button` loading o íconos de refresco (aceptables).

**Impacto concreto:** tres formas de spinner (`CircleNotch`, `SpinnerGap`, `Spinner`) y un `span` con borde; no heredan `aria-busy` ni el tamaño de `Button`.

**Corrección:** `<Button loading={pending}>` en los 3 botones, y un único `Spinner` en `components/ui` para los centrados.

**Novedad:** Nuevo

**Origen:** SCN-22
