# UIUX-259 — Huecos de las guardas ESLint de fecha y tipografía (inventario de `eslint-disable`)

Severidad: Informational · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8170-8191._

---

#### UIUX-259 — Huecos de las guardas ESLint de fecha y tipografía (inventario de `eslint-disable`)

**Severidad:** Informational

**Regla incumplida:** AGENTS.md §Date formatting; app/(app)/AGENTS.md A6 (Tipografía)

**Rutas afectadas:** transversal

**Archivo y líneas:**
`eslint.config.mjs:199` (`TYPE_SCALE_TOKEN`), `:286-305` (`UTC_TODAY_RESTRICTIONS`), `:394-408` (`files: ["**/*.tsx"]`)

**Evidencia:** [sólo estático] Inventario de `eslint-disable` en código de producto (excluye `react-hooks/exhaustive-deps` y `@next/next/*`): 25 líneas; `no-restricted-syntax`: 0; `local/no-string-kpi-value`: 0; `local/ui-type-scale`: 3, las tres con justificación escrita («normaliza el dato, no es un rótulo»): `app/(app)/dashboard/today-block.tsx:217`, `app/(app)/admin/cargos/position-form.tsx:103`, `app/(app)/combustibles/consumption-filters.tsx:116`.

**Impacto concreto:** ninguna regla está apagada con excusa, pero tres clases escapan por diseño: (1) la guarda UTC no ve la fecha en variable (SCN-03); (2) `ui-type-scale` sólo mira `.tsx`, un `className` armado en `.ts` pasa; (3) sólo prohíbe `uppercase` y `text-[9|10px]`, no `text-[13px]`/`text-[1.375rem]` (SCN-06).

**Corrección:** ampliar `TYPE_SCALE_TOKEN` a `text-\[\d+(\.\d+)?(px|rem)\]` salvo `1rem` (zoom de iOS, `components/ui/input.tsx:31`); aplicar la regla también a `**/*.ts` bajo `components/` y `lib/`; ver SCN-03 para la de fechas. El `first-letter:uppercase` de `today-block.tsx:218` se resuelve en origen (el título llega en minúscula) y no con una excepción.

**Novedad:** Nuevo

**Origen:** SCN-05
