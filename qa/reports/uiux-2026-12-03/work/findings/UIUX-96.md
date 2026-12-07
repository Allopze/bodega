# UIUX-96 — `Switch` compartido: objetivo de 36×20 px y sin indicador de foco de teclado (22 interruptores en Reglas de detección; también los de los diálogos de Integraciones)

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4156-4177._

---

#### UIUX-96 — `Switch` compartido: objetivo de 36×20 px y sin indicador de foco de teclado (22 interruptores en Reglas de detección; también los de los diálogos de Integraciones)

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.5.8 (tamaño mínimo 24×24 px) y 2.4.7 (foco visible); DESIGN.md § Accesibilidad («Foco: `:focus-visible` con outline 2px … aplicado de forma consistente»; «Targets táctiles de 44×44 px en mobile»); components/AGENTS.md (arreglar en el primitivo)

**Rutas afectadas:** `/combustibles/ajustes/reglas` (22 filas), `/combustibles/ajustes/integraciones` (interruptor «Actualización diaria» dentro de «Configurar Copec/VisionLink», `components/admin/integration-settings-dialog.tsx:180-185`); el primitivo lo usa además cualquier pantalla que importe `components/ui/switch.tsx` (no verificadas fuera de esta área)

**Archivo y líneas:**
`components/ui/switch.tsx:21-45` (`<label className="… h-5 w-9 …">` con `<input className="sr-only">`, sin `focus-within`/`has-[:focus-visible]`; es un `checkbox`, sin `role="switch"`)

**Evidencia:** [ejecución] en `/combustibles/ajustes/reglas`, medido con Playwright: tamaño del `label` = 36×20 px; con el `input` enfocado por teclado (`:focus-visible` verdadero) `outlineStyle = "none"` y `boxShadow = "none"` en el `label`. El `input` es `sr-only` (1 px), así que su contorno no se ve.

**Impacto concreto:** al pasar con Tab por la lista de 22 reglas no se ve cuál está enfocada; en el teléfono el interruptor de 20 px de alto se acierta mal (y, según CMB1-03/04, una pulsación errónea desactiva una regla de detección sin confirmación).

**Corrección:** en `Switch`, `has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--color-primary)]` y un área táctil de ≥ 44 px bajo `sm` (padding o `min-h-11`) con la pista visual de 36×20 dentro; exponerlo como `role="switch"` con `aria-checked`.

**Novedad:** Nuevo

**Origen:** CMB1-22
