# UIUX-217 — Ficha de factura registrada: los mismos datos dos veces y un formulario entero deshabilitado como si fuera lectura

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7144-7166._

---

#### UIUX-217 — Ficha de factura registrada: los mismos datos dos veces y un formulario entero deshabilitado como si fuera lectura

**Severidad:** Low

**Regla incumplida:** A5 (una cifra no se repite en dos controles) y A3 (la ficha no es un formulario permanente)

**Rutas afectadas:** `/combustibles/cargas/factura/[id]` (las 210 facturas del entorno están `registered`)

**Archivo y líneas:**
`components/combustibles/load-detail/factura-load-detail.tsx:61-63`, `:74-76`; `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:100`, `:203-336` (`disabled={!isEditable}` en cada control)

**Evidencia:** [ejecución parcial] la ficha abre con «Datos de la carga» (equipo, faena, fecha, litros, lectura, cómo llegó, estado, proveedor, N.º boleta) y debajo la sección «Factura» repite fecha, tipo de tarjeta, equipo, proveedor, faena, producto, boleta, kilómetro, horómetro, litros y montos en ≈ 15 controles `disabled` (3 tarjetas), más una insignia de estado (edit-fuel-load-form.tsx:129). `isEditable` exige `status==="draft"` y todas las del entorno están `registered` (consulta a `fuel_loads`), así que ese bloque es siempre de sólo lectura.
Captura `qa/reports/uiux-2026-12-03/CMB2-factura-desktop.png` (factura DEV-00019): bajo «Datos de la carga» (Estado «Registrada») viene la sección «Factura» con la insignia «Registrado» (otro género para el mismo estado; la lista de Facturas también dice «Registrado»), y su descripción sigue diciendo «Registrarla la cierra para edición» aunque ya está registrada; antes del formulario principal se abre «Corregir lectura del medidor» (Kilometraje vacío, Horómetro 12044) como formulario siempre abierto, y luego «Editar la carga» con la fecha, el servicio y el vehículo en gris.

**Impacto concreto:** quien sólo quiere ver el neto/IEC/IVA recorre dos pantallas de datos duplicados; los controles deshabilitados tienen contraste reducido (opacidad) y no se pueden seleccionar para copiar un monto.

**Corrección:** en estado no editable mostrar «Montos» como lista de hechos (`LoadFacts`: Neto, IEC fijo/variable, IVA, Total) y sólo montar el formulario cuando `isEditable`; unificar la insignia de estado con la de «Datos de la carga».

**Novedad:** Nuevo

**Origen:** CMB2-12
