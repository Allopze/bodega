# UIUX-235 — En el teléfono, controles de Mantención con alto fijo de 32–36 px: los selectores de «Incorporar desde la flota» (`h-9`) y el buscador de repuesto de «Nueva nota» (`h-8`)

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7603-7628._

---

#### UIUX-235 — En el teléfono, controles de Mantención con alto fijo de 32–36 px: los selectores de «Incorporar desde la flota» (`h-9`) y el buscador de repuesto de «Nueva nota» (`h-8`)

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Input/Select (móvil `h-11`, escritorio `sm:`) · punto 9 del encargo (blancos ≥ 44 px); `text-sm` (13 px) en un campo de texto dispara el zoom de iOS

**Rutas afectadas:** `/mantencion/equipos/incorporar`, `/mantencion/notas-pedido/nueva`

**Archivo y líneas:**
`components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:349,359,364`; `app/(app)/solicitudes/product-picker.tsx:172` (primitivo compartido que usa `components/mantencion/jefatura/notas-pedido/new-note-part-picker.tsx:134-146`); contraste correcto: `components/ui/combobox.tsx:143` (`h-11 sm:h-8 … text-[1rem] sm:text-sm`)

**Evidencia:** [ejecución] admin, 390 px: `Filtrar por faena` mide 358×36 en `/mantencion/equipos/incorporar`; el campo «Describe el repuesto…» mide 290×32 en `/mantencion/notas-pedido/nueva`. El resto de las listas de Mantención usan `h-11 … sm:h-8` (`ot-list-filters.tsx:14`, `equipment-filters.tsx:16`).
```
<OptionSelect aria-label="Filtrar por faena" className="h-9 w-full sm:w-52" ...>      // fleet-incorporation-panel.tsx:349 (también :359 y :364)
"h-8 w-full rounded-[var(--radius-sm)] border ... pl-7 pr-3 text-sm"                  // product-picker.tsx:172
```

**Impacto concreto:** tres selectores de 36 px (medido el de faena; los otros dos usan la misma clase) y un buscador de 32 px en la pantalla que se usa para incorporar vehículos en bloque y para pedir repuestos; se aciertan peor con el pulgar y el campo de 13 px hace saltar el zoom en iPhone.

**Corrección:** `h-11 sm:h-9` en los tres `OptionSelect`; en `ProductPicker`, `h-11 sm:h-8 text-[1rem] sm:text-sm` (como `Combobox`).

**Novedad:** Nuevo

**Origen:** MAN-23
