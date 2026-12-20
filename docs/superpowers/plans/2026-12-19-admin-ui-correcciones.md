# Correcciones de UI en Administración (revisión visual 2026-12-18/19)

Origen: revisión visual de las 58 pantallas de `/admin` (listados, pestañas, diálogos de crear/editar, menús de fila, envío vacío, valores fuera de rango, 390 px y 1024 px). Capturas en el scratchpad de la sesión (`capturas/`, `capturas2/`, `capturas3/`); se pierden si se limpia `/private/tmp`, así que el recorrido se vuelve a correr al final (ver «Verificación»).

Sin migraciones ni cambios de datos. Toca autorización/navegación sólo en dos puntos (Suplencias en el menú, `/admin/epps` como redirección): ahí rige la paridad de `AGENTS.md` (ruta, `requirePermission`, `modules/registry.ts`, `modules/permissions.ts`, manifest).

## Ritmo

- **Fase 0** en la sesión principal (piezas compartidas, una sola mano).
- **Fase 1**: seis líneas Sonnet en paralelo, cada una dueña exclusiva de sus carpetas. Sin `git stash/checkout/restore`, sin `tsc` completo ni suites completas dentro de las líneas (OOM); sólo `npx vitest run` de sus archivos y `npx eslint` de lo tocado.
- **Fase 2**: integración y una sola verificación al final.

## Decisiones (recomendación por defecto entre paréntesis)

| # | Decisión | Recomendación |
|---|----------|---------------|
| D1 | Ancho de las pantallas de ajustes | Pasar Parámetros, Parámetros operativos y Lector de letra a `wide` con grilla de tarjetas a 2 columnas desde `xl`, campos numéricos con ancho propio (como Informe de flota). `form` queda para formularios cortos de verdad. Se documenta en `app/AGENTS.md`. |
| D2 | Validación en el navegador | `noValidate` en los formularios de admin y errores propios bajo cada campo (todos a la vez), como ya hacen 27 formularios de la app. Se mantiene `required` por el asterisco y `aria-required`. |
| D3 | Contenedores `form`/`workbench` centrados | Alinearlos a la izquierda, con el título; el vacío queda a la derecha y no a los dos lados. |
| D4 | Código/identificador en uso (roles, cargos, capacidades) | Sólo lectura al editar si está en uso, con la razón al lado. Revisión con Opus por tocar integridad. |
| D5 | `/admin/epps` duplicada | Redirigir a `/admin/productos/familias` y quitarla del registro. |
| D6 | Suplencias huérfana | Agregarla a «Personas y acceso» con su permiso, quitar «(R7)» y el botón duplicado. |

## Fase 0 — piezas compartidas (sesión principal)

| Pieza | Archivo | Cambio | Corrige |
|-------|---------|--------|---------|
| Placeholder | `components/ui/input.tsx`, `textarea.tsx` | `placeholder:font-normal` (hoy hereda `font-medium` y parece texto escrito) | ejemplos «monogas», «ASIR»… en todos los diálogos |
| Pie del diálogo | `components/ui/dialog.tsx` (`DialogFooter`) | pie pegado al fondo del área con scroll (`sticky bottom-0`, fondo y borde superior), para que «Guardar» siempre se vea | Lector de letra, Nuevo proveedor, Nuevo producto, Editar vehículo |
| Errores de zod | `lib/validation/zod-locale.ts` | `customError` global: `invalid_type` con entrada vacía/undefined → «Completa este campo»; el resto cae al locale `es` | «Entrada inválida: se esperaba texto, recibido indefinido» |
| Ancho de página | `components/ui/page-container.tsx` + `app/AGENTS.md` | D3 y regla nueva de D1 | desfase título/contenido |
| Encabezado lleno | patrón, sin componente nuevo | con más de 2 acciones en `PageHeader.actions`, el primario («Nuevo X») queda a la vista y las secundarias (Exportar, Importar) van a un `DropdownMenu` disparado por `OverflowTrigger` (`components/ui/controls-bar.tsx`); exportar desde un ítem usa `useXlsxExport` (`components/ui/export-button.tsx`). Lo aplica cada línea en sus páginas | Trabajadores, Vehículos, Productos, Proveedores |
| Contrato de textos | esta tabla | ver «Glosario» abajo | nombres dispares |

**Glosario (lo usan todas las líneas):** botón de página «Nuevo X» con ícono +; título del diálogo igual al botón («Nuevo contenedor»); botón de enviar «Crear X» / «Guardar cambios»; pie siempre «Cancelar» (con borde) + primario a la derecha; editar titulado «Editar X» con subtítulo del registro; plurales con `pluralize` de `lib/utils.ts` (nada de «(s)»); contadores de pestaña «Activos 37» (sin paréntesis); tú, nunca usted; sin códigos internos a la vista salvo donde el código es el dato (SKU, patente).

## Fase 1 — líneas paralelas

Cada línea, además de lo listado:
- **Tablas en teléfono**: reemplaza cada `<Table>` crudo de sus carpetas por `DataTable` con contrato móvil o `ResponsiveDataList` (son justo las que se cortan a 390 px).
- **Validación**: D2 en sus formularios; cada acción devuelve `fieldErrors` de todos los campos a la vez.
- **Glosario** aplicado a sus diálogos y botones; actualiza los E2E que dependan de textos cambiados (lista en «Verificación»).

### L1 · Parámetros y configuración
Carpetas: `admin/parametros/**`, `admin/parametros-operativos`, `admin/lector-letra`, `admin/configuracion`, `admin/modulos`.
- D1 en las 10 páginas; guardar en la misma posición y con la misma etiqueta («Guardar cambios» + «Descartar cambios»).
- Analítica: `step` a 1 (hoy rechaza todo lo que no sea múltiplo de 100.000).
- Parámetros operativos: campo vacío = error, no «Guardado» en silencio; motor de PDF en una sola línea mientras sólo exista Chromium; separador de miles en la ayuda y en el valor.
- TI: unidad «horas» en cada etiqueta (hoy la ayuda dice días).
- Bodega: un solo mensaje de campo vacío. Prevención: predeterminado y rango como los demás.
- Impuestos: título «IVA» una vez; «Agregar vigencia» tras un botón, no siempre abierto; alinear la fila Rige desde/IVA/Nota; quitar «Migrado desde system_settings».
- Mantención: título y etiqueta «Umbral de «Próxima»» no repetidos. Compras: encabezado de la columna Estado; «Guardar reglas» junto a las reglas.
- Configuración: dirección en área de texto; N° de adherente fuera de «Datos para OC».
- Módulos: buscador + grupos plegables; insignias de distinto color; filas en 2 columnas desde `xl`.
- Lector de letra: ayudas sin «Del servidor (.env)» repetido; nombre del llavero correcto.

### L2 · Integraciones y sistema
Carpetas: `admin/almacenamiento`, `admin/backups`, `admin/correo-smtp`, `admin/dte`, `admin/talana`, `admin/seguridad`, `admin/notificaciones`, `admin/auditoria`, `admin/page.tsx` (inicio), `admin/folios`, `admin/plantillas`.
- Inicio: severidad de las tarjetas de salud (sin respaldo/correo/volumen = rojo; DTE pausada ≠ «atrasada»); tarjetas enlazadas a su pantalla.
- Respaldos: etiquetar los números sueltos, quitar «()», una sola alarma, hora en Chile (convertir a UTC al guardar).
- Almacenamiento: apilar «Backend activo» en angosto; «Probar conexión» después de «Guardar»; motivo del guardar deshabilitado.
- Correo: menú/título «Correo»; un aviso de llavero; un estado por proveedor.
- DTE: un aviso coherente; etiqueta y formato del selector de mes; «Sincronizar ahora» deshabilitado con motivo si está pausada.
- Talana: vacíos según el estado (apagada ≠ «corre a las 06:30»); quitar fragmentos sueltos.
- Seguridad: «claves» → «bloqueos»; un solo vacío; purgar deshabilitado sin nada que purgar.
- Notificaciones: filtros (usuario, tipo, estado); «OT OT-» sin repetir; «Purgar» con confirmación y texto claro.
- Auditoría: fechas con el control de fecha de la plataforma (no el nativo mm/dd/yyyy); entidad traducida; plurales.
- Folios: nombre del documento junto al prefijo.
- Plantillas: `runFormAction` en editar y restaurar (`template-list.tsx:128,141`) para no perder lo escrito si falla la red; vacío sin ámbar.

### L3 · Personas y acceso
Carpetas: `admin/usuarios`, `admin/roles`, `admin/cargos`, `admin/trabajadores`, `admin/suplencias`, `admin/centros-costo`.
- Usuarios: Nuevo usuario con nombre y correo primero, roles después y en columnas; botón habilitado que valida y dice qué falta; Invitar con el mismo ancho y sin nombres de rol cortados; filtros por rol y estado; avatar con iniciales reales; sin código de faena repetido.
- Roles: etiqueta antes del identificador (identificador derivado); D4; un solo «1 usuario tiene este rol»; sin columna Slug.
- Cargos: «Nuevo registro» → botón según la pestaña; nombre antes que código; D4; licencias sin cortar; capacidades sin `drives_vehicle` a la vista.
- Trabajadores: orden natural; «Sin cargo» filtra bien; cargo obligatorio sin «Sin clasificar» preseleccionado; encabezado según el patrón de Fase 0; «Al día» con contexto.
- Suplencias: D6; error dentro del diálogo; obligatorios marcados.

### L4 · Bodega y equipos
Carpetas: `admin/productos/**`, `admin/epps`, `admin/contenedores/**`, `admin/equipos/**`, `admin/inventario-faena/**`, `admin/desviaciones`.
- Productos: explicar o quitar los triángulos; «Approved» → español; sacar el selector de talla de la celda; «Gestionar categorías» abre la lista; «Siguiente» dice qué falta; crear y editar con los mismos nombres de paso.
- Familias EPP: D5; editar titulado «Editar familia» con el campo Tipo; ayuda de vida útil junto a su campo; un solo estilo de pestañas.
- Contenedores/Inventario/Desviaciones: faena por defecto = la activa de la persona (o vacía), nunca la primera de la lista; «Cancelar» en el pie; casilla «Vigente» con texto y estilo de la plataforma; importar sin «preview» ni jerga.
- Inventario: «Sin extintor asignado» según el tipo de recurso; un solo aviso por brecha.
- Equipos: «Tipo» como lista (o normalizar tildes); ficha con acciones y sin «Versión del registro».

### L5 · Flota, faenas y proveedores
Carpetas: `admin/faenas/**`, `admin/flota-catalogos/**`, `admin/proveedores`.
- Vehículos: crear y editar con los mismos campos y reglas; título por patente; filtros por faena y tipo; un solo estado; encabezado según Fase 0.
- Faenas: «Código» con asterisco coherente con «se genera solo»; «Inactivas» = «Cerradas»; acciones de fila con el patrón único; ficha con código, región y sus equipos.
- Estanques/Productos combustible/Tipos de equipo: obligatorios marcados; sin valores por defecto en obligatorios; códigos internos traducidos (GASOLINE, station_wagon…); columnas ordenables.
- Proveedores (ambos): mismo nombre de campo (Correo) y formato de RUT; «Razón social» con su mensaje; «Proveedor general» sin «Crear o resolver por RUT» cuando ya está vinculado; botón crear en el encabezado.
- Catálogos de flota (portada): «Viajes y consumo» fuera; formulario distinguible de las tarjetas de navegación.

### L6 · Catálogos de prevención y TI
Carpetas: `admin/pdtp-catalogos`, `admin/taxonomia-sst`, `admin/escenarios-emergencia`, `admin/tipos-activo`.
- PDTP: estados en español; pestaña «Programas» (no «activos» si trae borradores); títulos en vez de slugs; «Nuevo» según la pestaña; acciones de fila en menú.
- Taxonomía SST: todos los errores a la vez; nombre antes que código; sin «snake_case»; «Nuevo tipo de documento».
- Escenarios: error en el campo Nombre (hoy sólo un aviso genérico duplicado); columna Uso sin partir; Desactivar en el menú.
- Tipos de activo: «specs» → «especificaciones»; plurales.

## Fase 2 — verificación (una sola vez, al final)

1. `npm run typecheck` y `npm run lint`.
2. `npx vitest run` de los archivos de prueba vecinos a lo tocado (unit + PGlite afectadas en una invocación).
3. E2E en worktree desechable (no en el checkout del dev), sólo los specs de admin afectados: `admin-contenedores`, `admin-flow`, `admin-index`, `admin-roles-acceso`, `catalogs-migrated`, `emergency-resource-catalog`, `trabajadores-clasificar`, `contratos-faena`, `repuestos-catalogo`, `navegacion-por-rol` (por D5/D6), `shell-scroll` (por Fase 0).
4. Repetir el recorrido de capturas (`capturar-admin.mjs` + `capturar-interno.mjs` + `probar-validacion.mjs`) y revisar sólo las pantallas tocadas contra la lista de hallazgos.
5. Revisión Opus de D4 (identificadores en uso) antes de fusionar.

El resto (test:fast y test:pglite completos, E2E amplia) lo corre el CI en el push.

## Fuera de alcance

Importaciones con archivo de punta a punta, acciones de ejecución directa (sincronizar, respaldar, purgar, borrar), uso con lector de pantalla más allá de axe y Tab, y pantallas fuera de `/admin`.
