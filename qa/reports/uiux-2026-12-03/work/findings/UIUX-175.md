# UIUX-175 — Tabla enmarcada dentro de un `<details>` con borde (marco doble)

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6168-6189._

---

#### UIUX-175 — Tabla enmarcada dentro de un `<details>` con borde (marco doble)

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Table («`framed={false}`»); DESIGN.md §Radios anidados

**Rutas afectadas:** `/flota/monitoreo` (dispositivos GPS sin vincular)

**Archivo y líneas:**
`app/(app)/flota/monitoreo/gps-device-links.tsx:178` (TableRoot sin `framed={false}` dentro del `<details … rounded-[var(--radius)] border … px-3 py-2>`)

**Evidencia:** [sólo estático] Escaneo AST de `DataTable|TableRoot` dentro de `Card|Section|details|DashboardPanel`: 1 caso real (los otros 7 candidatos usan un `Section` sin marco, falsos positivos). `className="rounded-none border-0"` sobre tablas: 0 en el repo.

**Impacto concreto:** dos bordes concéntricos con radios 8 y 20 px.

**Corrección:** `framed={false}` en esa `TableRoot`.

**Novedad:** Nuevo

**Origen:** SCN-33
