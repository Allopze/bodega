# UIUX-93 — «Importar facturas en Excel» crea vehículos, proveedores y faenas sin decir cuántos y con colores literales, fechas ISO y mensajes de error crudos

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4087-4108._

---

#### UIUX-93 — «Importar facturas en Excel» crea vehículos, proveedores y faenas sin decir cuántos y con colores literales, fechas ISO y mensajes de error crudos

**Severidad:** Medium

**Regla incumplida:** Prioridad: integridad de datos; prompt de auditoría («importaciones: confirmación y resumen del efecto»); DESIGN.md (tokens, no hay dark mode); A6 (fechas con `formatDate`, siglas con título)

**Rutas afectadas:** `/combustibles/fuentes?agregar=facturas`

**Archivo y líneas:**
`app/(app)/combustibles/import-fuel-modal-preview.tsx:70-79` (casilla «Crear automáticamente vehículos y proveedores faltantes» sin cuenta), `:84-135` (opciones «Crear faena «X»» y «Omitir estas filas» en un `Select`), `:226` (`{l.loadDate}` ISO), `:209` («Serv.» sin título), `:239-242` (`toLocaleString`), `app/(app)/combustibles/import-fuel-modal-upload.tsx:68` (`bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300`), `app/(app)/combustibles/import-fuel-modal.tsx:100,154` (`toast.error(\`Error al importar: ${err.message}\`)`)

**Evidencia:** [sólo estático] la casilla de «crear» y el `Select` de faenas son lo que decide si el import crea registros maestros, pero la vista previa sólo dice «N cargas», «Errores» y «Duplicados»; en el importador de planilla la misma casilla sí lleva la cuenta («Crear automáticamente los N vehículos sin catálogo»). `bg-blue-50` y las variantes `dark:` son colores literales fuera de los tokens (la plataforma es sólo clara). Al fallar la red el aviso queda «Error al importar: Failed to fetch».

**Impacto concreto:** quien confirma un Excel de facturas no sabe cuántos vehículos, proveedores o faenas nuevos va a crear en el catálogo (datos que luego no se pueden revertir desde «Archivos importados»); el mensaje de red en inglés no le dice qué hacer.

**Corrección:** calcular en la vista previa «Se crearán N vehículos, M proveedores y K faenas» (misma lógica que ya recorre `loads`) y mostrarlo junto al botón de confirmar; reemplazar el aviso azul por `Callout tone="info"`; `formatDate(l.loadDate)`, `formatQty`/`formatCLP`; traducir el fallo de red a «No se pudo enviar el archivo. Revisa la conexión e inténtalo de nuevo».

**Novedad:** Nuevo

**Origen:** CMB1-14
