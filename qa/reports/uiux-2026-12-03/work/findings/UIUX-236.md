# UIUX-236 — El enlace de `VehicleIdentity` y los enlaces de acción de los avisos miden 13–19 px de alto en el teléfono (el código del equipo, «Ver equipos sin pauta», los folios de la OT)

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7630-7655._

---

#### UIUX-236 — El enlace de `VehicleIdentity` y los enlaces de acción de los avisos miden 13–19 px de alto en el teléfono (el código del equipo, «Ver equipos sin pauta», los folios de la OT)

**Severidad:** Low

**Regla incumplida:** punto 9 del encargo (blancos ≥ 44 px en móvil; regla de la casa: WCAG 2.2 2.5.8 exime al enlace dentro de una oración, pero no al enlace de un renglón propio) · `components/AGENTS.md` (arreglar en el primitivo, no por pantalla)

**Rutas afectadas:** `/mantencion/repuestos/[id]` (17 enlaces «Ver ficha de KA-80»), `/mantencion/ot/[id]` («Ver ficha de GR-10», folios de «Registros firmados»), `/mantencion/registros/historicos?vista=formularios` y `/mantencion/registros/historicos/[id]` (código/patente del equipo), `/mantencion/equipos` y `/mantencion/pautas` (enlaces de los avisos)

**Archivo y líneas:**
`components/fleet/vehicle-identity.tsx:41,45-50` (primitivo); `app/(app)/mantencion/equipos/page.tsx:128-148` y `app/(app)/mantencion/pautas/page.tsx:46` (enlaces de `Callout`); `components/mantencion/jefatura/ot/ot-aside.tsx:147-152` (folios); la compensación local que ya existe en `components/mantencion/historial/history-table.tsx:139` (`[&_a]:inline-flex [&_a]:min-h-11`)

**Evidencia:** [ejecución] admin, 390 px: en `/mantencion/repuestos/[id]` 17 de 17 enlaces del equipo miden 44–56 × 19 px; `Ver ficha de GR-10` 110×19 y folios `MC-STF-0071` 88×17–19 en la OT; avisos de Equipos: «Ver equipos sin lecturas» 134×13, «Incorporar desde la flota» 140×13, «Ver cuáles» 58×13; Pautas: «Ver equipos sin pauta» 123×13. A 1440 px, `Ver ficha de DLFZ-34` mide 56×19.
```
<Link href={href} aria-label=... className={cn("font-mono text-sm font-medium tabular-nums whitespace-nowrap", "text-[var(--color-primary-ink)] ...")}>{primary}</Link>   // vehicle-identity.tsx:41,45-50 (sin min-h)
title={<span className="[&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center"><EquipmentName .../></span>}                                              // history-table.tsx:139 (parche local del mismo defecto)
```

**Impacto concreto:** el código del equipo es el enlace principal de casi todas las filas y fichas; a 19 px de alto se acierta mal con el pulgar y sin guantes, y los 17 enlaces de la ficha del repuesto están pegados uno bajo otro. Los avisos de «Falta completar» (exentos por 2.5.8 como enlaces en línea) son además la llamada a la acción de la pantalla.

**Corrección:** en `VehicleIdentity`, el enlace con `inline-flex min-h-11 items-center sm:min-h-0` (y retirar el parche de `history-table.tsx`); en `Callout`, un estilo de enlace de acción con el mismo alto táctil; en `ot-aside.tsx` y `record-aside.tsx`, `min-h-11 sm:min-h-0` en los folios.

**Novedad:** Nuevo (el parche local del Historial muestra que el defecto es conocido, pero no está corregido en el primitivo)

**Origen:** MAN-24
