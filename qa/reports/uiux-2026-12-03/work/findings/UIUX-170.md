# UIUX-170 — Superficies tipo tarjeta escritas a mano (137) en vez de `Card`; tres convenciones de borde/sombra

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6051-6072._

---

#### UIUX-170 — Superficies tipo tarjeta escritas a mano (137) en vez de `Card`; tres convenciones de borde/sombra

**Severidad:** Low

**Regla incumplida:** Reuse Before Creating; components/AGENTS.md (capa correcta); DESIGN.md §Radios y sombras (radios anidados)

**Rutas afectadas:** transversal, concentrado en `/prevencion/*` (incidentes, cgrd, pdtp, capacitación), `/ti/*`, `/admin/inventario-faena`

**Archivo y líneas:**
lista completa en `qa/reports/uiux-2026-12-03/data/scn/handcards-ast.txt` (comando `node handcard.mjs`); ejemplos: `app/(app)/prevencion/cgrd/cgrd-workbench.tsx:186`, `:217`, `:268`, `:315`, `:364`, `:404` (`rounded-xl border … bg-[var(--color-surface)] p-4`); `app/(app)/ti/accesos/access-matrix.tsx:105`, `…/access-systems-panel.tsx:102`, `…/checklists-panel.tsx:172`, `…/inactive-access-review.tsx:46` (`rounded-2xl … shadow-xs`); `app/(app)/prevencion/pdtp/page.tsx:276`, `:312`, `:333`, `:358`; `components/prevention/pdtp-scheduled-activity-panel.tsx:172`, `:183`

**Evidencia:** [sólo estático] 137 `className` con (`rounded-xl|2xl` + `border` + `bg-surface|white`) fuera de `components/ui/card.tsx`; por etiqueta: `<section>` 63, `<div>` 37, `<details>` 10, `<article>` 8, `<Link>` 5. Conviven `Card` (borde, sin sombra, `rounded-2xl`), `Card variant="feature"` (`rounded-xl` + sombra) y la versión a mano (`rounded-xl|2xl` + `shadow-xs`, con radios 12 y 20 px mezclados).

**Impacto concreto:** el radio y la sombra de una misma «tarjeta» cambian entre módulos (12 vs 20 px, con/sin sombra); cualquier ajuste del sistema exige tocar ~137 sitios.

**Corrección:** `Card` (y `CardHeader/CardContent`) en los 137; si hace falta la sombra de `app/AGENTS.md` regla 7, expresarla como `variant="floating"` de `Card` y no en cada pantalla.

**Novedad:** Nuevo

**Origen:** SCN-12
