# ListingToolbar: cobertura y verificación (2026-12-31)

Rama `feat/listing-toolbar`, desde `main` `0c9af71b6`. Contrato de la pieza: [`docs/ui/listing-toolbar.md`](../../../docs/ui/listing-toolbar.md).
El inventario por área tiene una fila por superficie, con lo que había, dónde quedó y con qué evidencia.

## Cobertura

263 superficies en 327 rutas, todas resueltas. Una pantalla con dos tablas que se filtran por separado cuenta como dos.

| Área | Superficies | Directa | Por adaptador | Alcance en la cabecera | Sin criterios | No es un filtro |
|---|---:|---:|---:|---:|---:|---:|
| [Recursos Humanos, Administración, Pendientes, Seguimiento, Reportes, Inicio, Soporte y portal](inventario/general.md) | 47 | 23 | 1 | 0 | 10 | 13 |
| [Adquisiciones, Bodega, Facturación y Peajes](inventario/adquisiciones.md) | 30 | 13 | 4 | 1 | 2 | 10 |
| [Flota, Control operacional y Combustibles](inventario/flota-combustibles.md) | 47 | 7 | 19 | 7 | 3 | 11 |
| [Mantención](inventario/mantencion.md) | 30 | 15 | 3 | 0 | 1 | 11 |
| [Prevención: Inspecciones, PDTP, MIPER, Permisos y PPA](inventario/prevencion-a.md) | 47 | 27 | 1 | 0 | 3 | 16 |
| [Prevención: demás áreas, y TI](inventario/prevencion-b-ti.md) | 62 | 32 | 5 | 0 | 8 | 17 |
| **Total** | **263** | **117** | **33** | **8** | **27** | **78** |

- **Por adaptador:** usa la barra a través de un componente compartido (`ServerListFilters`, `ControlFilters`, `InboxFilterBar`…) o, en los gráficos cruzados
  del Panel de mantención, pone su chip en la barra de la página.
- **Alcance en la cabecera:** período, o faena y período de un tablero, en `PageHeader.actions` con el control compartido. Es parte del contrato: no recorta
  una lista y ahí no ocupa una fila (ADQ-18, FLC-05, 06, 08, 09, 13 y 20). FLC-12 es el período de una sección, en su encabezado.
- **Sin criterios:** listas donde sólo busca el TopBar, o pestañas que cambian de conjunto de datos.
- **No es un filtro:** cifras y enlaces que llevan a otra lista, campos de formulario, fichas y selectores de un flujo (el buscador de equipos del mecánico).

Las 150 migradas se abrieron en el navegador.

## Verificación

| Qué | Resultado |
|---|---|
| 249 rutas sin parámetros, `main` contra la rama, 1366 px | Mismas direcciones y accesos; ningún desborde nuevo. La tabla sube en 71 rutas (mediana 32 px) |
| Las mismas 249 a 390 px | Ningún desborde nuevo |
| 215 direcciones con filtros ya puestos (enlaces de KPI, gráficos y pestañas) | Mismas filas y direcciones |
| 28 rutas a 320, 768, 1024 y 1920 px, y zoom al 200 % | Sin desborde |
| 28 rutas con tres roles restringidos | Mismos accesos y filas que `main` |
| Pulsar vistas (645), abrir la hoja y cerrarla con Escape (101), quitar un chip (40) | Sin errores de consola; el foco vuelve a la barra |
| Excel descargado de la misma dirección en `main` y en la rama | 114 direcciones con el administrador y 11 con dos roles restringidos: idénticos celda a celda |
| Segunda pasada: 58 direcciones que faltaban, con clics en vistas, hojas, tarjetas y paneles | Sin errores; en Mandantes y en la importación de EPP el total de cada vista coincide con sus filas |
| Personas, 1366 px con el menú abierto | Una fila; la tabla empieza en 145 px (antes, 228) |

La comparación fue entre dos compilaciones de producción sobre una copia local de la base de datos inventados de desarrollo.

Evidencia antes (izquierda) y después (derecha), con datos inventados: [Personas](evidencia/rrhh.png), [Solicitudes](evidencia/solicitudes.png),
[Compras](evidencia/compras.png), [Equipos](evidencia/mantencion_equipos.png), [Permisos](evidencia/prevencion_permisos.png),
[Usuarios](evidencia/admin_usuarios.png), [Pendientes](evidencia/pendientes.png), [Por revisar](evidencia/combustibles_revisar.png).

| Comando | Resultado |
|---|---|
| `typecheck`, `lint`, `check:secrets`, `check:drizzle-aliases`, `build` | Sin errores ni avisos |
| `test:fast` | 32.263 pasan, 0 fallan |
| `test:pglite` | 8.882 pasan, 1 falla, igual que en `main` (ver abajo) |
| E2E completa (1.456, en 4 bases aisladas) | 1.450 pasan, 4 omitidas, 2 fallan, igual que en `main` (ver abajo) |
| E2E de 18 archivos después del último ajuste de espaciado | 153 pasan |

El último ajuste sólo cambió el margen inferior de la barra en 27 usos; por eso no se repitió la E2E completa.

Fallas que ya están en `main`, comprobadas ahí:

- `lib/__tests__/pdtp-instrument-links.test.ts:1187` y `e2e/flota-documentos.spec.ts:72` fallan sólo el 31 de diciembre: usan esa fecha como futuro, o como
  único vencimiento de hoy.
- `e2e/prevencion-miper-interacciones.spec.ts:292` (volver al scroll anterior) es inestable: 2 de 6 repeticiones fallan en la rama y 2 de 6 en `main`.

## Datos preparados para la segunda pasada

En la copia desechable de la base se encendieron Traslados y Turnos, se sembraron los mandantes, se puso una licencia por renovar y se configuraron siete
actividades del PDTP para que el panel «Actividades programadas» tuviera trabajo.

Los 10 tipos de exportación del menú de Reportes no se descargaron: su menú, su ruta y `lib/reports` son idénticos a `main`.

## Cambios de comportamiento

- Cambiar de vista conserva los demás parámetros en Licencias, Cobertura y Cobranza; antes algunos se perdían.
- Condiciones que sólo llegaban por la dirección ahora tienen chip: propuestas de facturación, DTE, cobertura de stock, período de incidentes, `entidad` en Auditoría.
- Pasaron a la hoja: faena y contrato (Personas); tipo y pauta (Equipos); vencimiento, prioridad y orden (Tickets); orden (Activos); responsable (Flota);
  submódulo y responsable (Centro de vinculaciones).
- Las cifras de las vistas llevan separador de miles y van sin paréntesis. La densidad son dos íconos con los mismos nombres accesibles.
- Peajes: las faenas pasan de botones verdes a vistas subrayadas, pegadas arriba igual que antes. Portales: los años son vistas, no enlaces «Ver 2025».
- En Panel operacional, elegir contrato ya no remonta la tabla: conserva el foco y vuelve a la primera página.
- En el teléfono no se ofrece «Columnas» donde la lista son tarjetas.
- Los estados vacíos de Integraciones, Apps de TI y CPHS perdieron su «Ver todas»: la salida es el chip.

## Defectos previos encontrados

Existían en `main` antes de la barra. Se corrigieron el 2027-01-01 en `fix/listados-defectos-previos`; los recorridos están en `e2e/listados-filtros-servidor.spec.ts`. Dos anotaciones eran inexactas al revisarlas: Taxonomía SST y Equipos.

| Severidad | Dónde | Qué pasaba | Cómo quedó |
|---|---|---|---|
| Media | Inicio → Pendientes | El enlace perdía la faena | Envía `faena` |
| Media | Excel de Solicitudes | Ignoraba `urgencia` | La aplica |
| Media | Excel de Entregas | Ignoraba la búsqueda | Usa el predicado del historial |
| Media | Excel de Tarjeta y terreno | Ignoraba búsqueda y cobertura | Comparte `filterTaeCopecRows` con la pantalla |
| Media | Excel de Cargas | Con `tae_export` y sin `export` ignoraba equipo y avanzados (con `export` ya estaba bien) | Usa las condiciones de la lista (`taeSubmissionsFilterSql`) |
| Media | Excel de Equipos | Las filas ya salían recortadas; su hoja de datos no declaraba «Requiere tu atención» | Lo declara |
| Media | Guías de despacho | Con `antiguedad` puesta, cambiar el estado no hacía nada | Elegir un estado suelta la antigüedad |
| Media | Registro documental | 50 documentos y sin paginar | Pagina; busca y filtra «sin clasificar» en el servidor, con buscador propio |
| Media | Flota | Ordenaba sólo las 25 filas de la página | `?orden=` y `?dir=` en el servidor (`serverSort` de `DataTable`) |
| Baja | Cobertura PDTP | El TopBar ocultaba el buscador que la lista lee | Lo muestra |
| — | Taxonomía SST | No era un defecto: cada tabla trae su buscador | Sin cambios |
| Baja | Emergencias · Planes | El buscador no filtraba | Filtra por código, plan y faena |
| Baja | Pendientes, Inventario por faena, Habilitación, Accesos | «Limpiar filtros» borraba la vista o el modo | Los conserva |
| Baja | Seguimiento | `oc_pendiente` (y la búsqueda) se perdían al cambiar de pestaña | Viajan |
| Baja | Facturación · Propuestas | No leía `?propuesta=` | Muestra esa propuesta, con su chip |
| Baja | Flota, Conductores, catálogo de vehículos, `ControlFilters`, `FamilyFilters`, listas de Mantención | «Tu faena» convivía con el selector | Declaran `useWorksiteFilterPresence` |

Después se declaró el mismo aviso en las demás listas con selector de faena (Prevención, TI, Personas, Contenedores, Inventario por faena, Integridad operacional y el historial anterior de Mantención). `listing-toolbar-usage.test.ts` lo exige y nombra las cuatro excepciones.

El resto, menor, está en «Riesgos» y «Diferencias y pendientes» de cada inventario.
