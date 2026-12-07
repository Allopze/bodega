# UIUX-215 — Cargas: la columna «Pendiente» dice el estado, no la acción, y la lista no ofrece «Requiere tu atención (N)» (TB3/TB5)

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7098-7119._

---

#### UIUX-215 — Cargas: la columna «Pendiente» dice el estado, no la acción, y la lista no ofrece «Requiere tu atención (N)» (TB3/TB5)

**Severidad:** Low

**Regla incumplida:** TB3 (verbo en infinitivo), TB5 (`SegmentedControl` `Todos · Requiere tu atención (N)` como primer filtro)

**Rutas afectadas:** `/combustibles/cargas`

**Archivo y líneas:**
`lib/combustibles/fuel-log-shared.ts:122-127` («Por decidir», «Con observación», «Revisión pedida», «Caso abierto»); `app/(app)/combustibles/cargas/bitacora-table.tsx:61-72`, `:127`; `app/(app)/combustibles/cargas/cargas-filters.tsx:36-40`, `:308-318` (el filtro vive como opción del `Select` de estado)

**Evidencia:** [sólo estático] las insignias de «Pendiente» son estados (`MetaBadge … variant: "signal"`) con motivos cortos («Lectura menor», «Valor de relleno»); el atajo «con algo pendiente» es una opción dentro del `Select` «Cualquier estado» y su cifra (`pendingTotal`) sólo aparece en la línea «Nada por validar… ; N cargas con algo pendiente» cuando las cuatro señales están en cero (`attention-strip.tsx:15-20`).

**Impacto concreto:** quien revisa no ve «qué hacer» (Decidir / Corregir / Revisar) sino un estado; no hay un conmutador visible con el contador de lo que le toca.

**Corrección:** la insignia de acción lleva el verbo («Decidir», «Corregir», «Revisar el caso») y el motivo va en `title`; agregar el `SegmentedControl` `Todos · Requiere tu atención (N)` calculado en servidor con la misma condición que dispara la acción.

**Novedad:** Nuevo

**Origen:** CMB2-07
