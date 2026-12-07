# UIUX-85 — Conteo físico: la cifra que se teclea en el teléfono mide 32 px (la regla es ≥ 44 px) porque la clase local pisa el alto del primitivo

Severidad: Medium · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3903-3924._

---

#### UIUX-85 — Conteo físico: la cifra que se teclea en el teléfono mide 32 px (la regla es ≥ 44 px) porque la clase local pisa el alto del primitivo

**Severidad:** Medium

**Regla incumplida:** TB6 / DESIGN.md «Accesibilidad» (blancos táctiles ≥ 44×44 px en móvil); WCAG 2.2 2.5.8 (mínimo 24 px, aquí cumple) y objetivo de faena de 44 px

**Rutas afectadas:** `/bodega` (Registrar movimiento › Conteo físico)

**Archivo y líneas:**
`app/(app)/bodega/physical-inventory-panel.tsx:140` (buscador `className="h-8 pl-8 text-xs"`) y `:192-202` (`<Input … name="countedQuantity" className="h-8 text-right tabular-nums" />`); `components/ui/input.tsx:25` (el primitivo es `h-11 sm:h-[34px]`)

**Evidencia:** [estático] `className="h-8 text-right tabular-nums"` sin prefijo `sm:` → `twMerge` deja ganar `h-8` en todos los anchos. El conteo repite este input por cada producto (decenas por faena) en una grilla `grid-cols-[minmax(0,1fr)_92px_72px]`.

**Impacto concreto:** la tarea más repetitiva del bodeguero —tocar una fila y teclear la cantidad contada— se hace con un campo de 32 px de alto y 92 px de ancho, con guantes o con el teléfono en la otra mano; los toques caen en la fila vecina.

**Corrección:** `h-11 sm:h-8` en ambos (el patrón que ya usan `BodegaFilters` y `GuideFilters`: `h-11 … sm:h-8`) y `inputMode="decimal"` según `quantityStep`.

**Novedad:** Nuevo

**Origen:** OPE-21
