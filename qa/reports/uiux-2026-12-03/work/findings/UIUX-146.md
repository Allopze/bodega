# UIUX-146 — `StateBadge`/`MetaBadge` muestran el valor crudo del enum cuando el estado no está en el mapa

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5443-5468._

---

#### UIUX-146 — `StateBadge`/`MetaBadge` muestran el valor crudo del enum cuando el estado no está en el mapa

**Severidad:** Low

**Regla incumplida:** app/(app)/AGENTS.md A6 («nunca muestres el valor crudo de enum (`SUBMITTED`)»); Checklist: terminology consistency

**Rutas afectadas:** toda pantalla con `StateBadge`/`MetaBadge`/`metaFor` (≈ 30 archivos); el rastreo no encontró casos en las 220 rutas leídas (`rawEnums` sólo trae variables de entorno y `HISTORICAL_UNSPECIFIED` en `/admin/flota-catalogos/productos-combustible`, que no es un badge)

**Archivo y líneas:**
components/states/state-badge.tsx:262-269 (`?? { label: state, variant: "default", family: "neutral" }` en cada rama de `getStateMeta`), 320 (`metaFor`: `map[state] ?? { label: state, variant: "default" }`)

**Evidencia:** [sólo estático]
```
default: return ITEM_STATE_META[state as ItemStatus] ?? { label: state, variant: "default", family: "neutral" }
```
Un estado nuevo en el esquema (`pending_review`, `PARTIALLY_RECEIVED`) se pinta tal cual como texto gris sin aviso ni test que lo detecte; además las descripciones largas de cada estado van sólo en `title` (no accesibles por teclado ni táctiles).

**Impacto concreto:** la próxima migración que agregue un estado deja una insignia con el identificador interno en pantalla hasta que alguien lo note; el glosario por `title` no llega al teléfono.

**Corrección:** en `state-badge.tsx` el fallback debe humanizar (`state.replace(/_/g, " ")` en caja de oración) y registrar un `console.warn` fuera de producción; un test que recorra los enums de `lib/validation` contra `*_STATE_META` (como `modal-alto-estable.test.ts`); la descripción larga a `Tooltip` con botón enfocable o al texto secundario de la fila.

**Novedad:** Nuevo

**Origen:** PRI-19
