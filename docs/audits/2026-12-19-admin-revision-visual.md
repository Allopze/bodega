# Revisión visual de Administración — hallazgos (2026-12-18/19)

Base: 58 rutas de `/admin` en `bodega_dev` (datos E2E/mock), entrando como Administrador. Listados a 1440 y 1920 px, pestañas, diálogos de crear/editar, menú y editar de la primera fila, envío vacío, valores fuera de rango, 390 px y tablas a 1024 px. Sin errores de consola ni respuestas ≥400; 96 enlaces internos sanos; axe (WCAG 2.1 AA) sin violaciones.

Plan de corrección: `docs/superpowers/plans/2026-12-19-admin-ui-correcciones.md` (líneas L1–L6). Los nombres de datos «E2E»/«Demo» no son defectos.

**Notas de lectura**
- Los globos «Please fill out this field.» / «Value must be…» son la validación nativa del navegador en el idioma del navegador (el de prueba estaba en inglés; en Chrome en español salen en español). El defecto es que marcan un campo por vez, tapan el campo siguiente y no se parecen a los errores de la plataforma: se resuelve con D2 (`noValidate` + errores propios).
- «Editar tramo» con selects vacíos (Compras) es efecto de los tramos de prueba `demo-1`, no un defecto.

## Transversales (Fase 0 y glosario)

- Ejemplos (placeholder) en negrita que parecen valores: «Nombre requerido» sobre «Detector monogás H2S». → Fase 0 (`input.tsx`).
- Pie de `Dialog` dentro del scroll: «Guardar»/«Probar conexión» del Lector de letra bajo el borde, sin indicio. → Fase 0 (`DialogFooter` fijo).
- «Entrada inválida: se esperaba texto, recibido indefinido» (Nuevo vehículo). → Fase 0 (`zod-locale.ts`).
- Contenido `form`/`workbench` centrado, desalineado del título (~390 px a 1920, ~130 px en fichas). → Fase 0 (`PageContainer`).
- Encabezados con muchas acciones: la ruta queda en «I… / Admi… / Trab…», la bajada en 3 líneas, botones en dos filas (Trabajadores, Vehículos, Productos). → acciones secundarias a «Más acciones».
- Nombres menú/título/ruta distintos: Días de aviso/Parámetros de alertas/Alertas; Correo SMTP/Configuración de correo/Correo (ya no es SMTP); Prevención (CAPA)/Prevención; Bodega y entregas/Bodega; Vehículos/Vehículos de combustible. La ruta incluye «Parámetros de negocio» en unas y no en otras. Ítems del menú cortados («Catálogos de fl…», «Escenarios de emerge…», «Almacenamiento de d…»). Descripciones cortadas a 2 líneas con «…».
- Acciones de fila en 4 estilos (menú ⋯; texto «Editar»; lápiz + interruptor sin texto; «Editar» + botón «Desactivar» con borde en cada fila).
- Botón crear: «Nuevo registro», «Nuevo», «Nuevo tipo», con y sin ícono +, «+» escrito (Suplencias), botón en el cuerpo (Proveedores de combustible). Título del diálogo ≠ botón («Nuevo centro» → «Nuevo centro de costo»; «Nuevo producto» → «Nuevo producto combustible»). Pie «Agregar»/«Crear X»/«Guardar»; sin «Cancelar» en Contenedores y Nuevo recurso; «Cancelar» sin borde en los importadores.
- Guardar en distintos lugares y con distintas etiquetas («Guardar», «Guardar parámetro(s)», «Guardar plazos», «Guardar reglas»; «Descartar cambios» vs «Restablecer»). Títulos de tarjeta 13 vs 18 px.
- Plurales: «1 regiones», «1 proveedores · 1 activos», «1 familia(s)», «0 escenario(s)», «4 trabajador(es)», «4 activo(s)», «1 submódulo · 1 activos», «esta página: 1 acciones · 1 usuarios · 1 entidades». Contadores «Activos 37» vs «Activos (1)». Cero con barra en monoespaciada.
- Jerga a la vista: (.env), keyring, `DTE_SETTINGS_KEYRING`, `GENERATED_DOCS_ARCHIVE_ENABLED`, filesystem, Backend activo, timeout, bind mount, path, upload, cron, (ms), importer, CodEmp, Slug, snake_case, specs, preview, token, «Migrado desde system_settings», códigos GASOLINE/KEROSENE/HISTORICAL_UNSPECIFIED/other/station_wagon/drives_vehicle, «(approvals:approve)», «Approved», «in_review/draft/active». Usted mezclado con tú.
- Validación inconsistente: unos diálogos marcan todos los campos (Centros de costo, Trabajadores, Equipos), otros uno por vez (Roles, Taxonomía SST), otros sólo un aviso genérico (Escenarios) o el error detrás del diálogo (Suplencias). Obligatorios sin asterisco (Estanques, Suplencias); obligatorios con valor por defecto que no obligan a decidir (Cargo «Sin clasificar», Categoría «Otro», «Otros/Sin medidor/No aplica»). Mensaje que no nombra el campo («Razón social» → «Nombre requerido»).
- Código técnico pedido antes que el nombre (Roles, Cargos, Capacidades, Taxonomía SST) y editable aunque esté en uso (D4).
- Foco inicial en la X en unos diálogos y en el primer campo en otros.
- Teléfono: tablas `<Table>` crudas cortadas sin indicio de scroll (Contenedores, Estanques, Productos de combustible, Tipos de equipo, Compras/tramos, Impuestos/IEC, DTE/historial, Inventario, revisión de importación EPP); acciones sólo con íconos ~20 px y el interruptor de desactivar luce «encendido»; tarjetas muy altas (Vehículos ~220 px, Trabajadores, Auditoría, Notificaciones). A 1024 px la tabla de Usuarios esconde la columna de acciones.

## L1 · Parámetros y configuración

- 10 páginas `form` (Impuestos, Compras, Días de aviso, Mantención, Prevención, TI, Analítica, Bodega, Parámetros operativos, Lector de letra) → `wide` + grilla (D1). Campos numéricos de 790 px.
- Analítica: `step={100_000}` rechaza todo monto que no sea múltiplo de 100.000; «5000000» sin separador.
- Parámetros operativos: campo vacío → «Guardado» y conserva el valor anterior en silencio (`readNumber` devuelve `undefined`); 2536 px en una columna; motor de PDF con 5 selectores deshabilitados «Solo Chromium por ahora»; «10000»/«200000» sin separador; jerga (`notifications-retention`, `PDTP_EVIDENCE_RETENTION_DELETE=true`, pdfcpn); «Restablecer» ambiguo; checkboxes de Mantención con etiquetas de 3 líneas.
- TI: los plazos se piden en horas pero la ayuda habla en días («Hoy: 2 días»).
- Bodega: el campo vacío muestra dos mensajes; la aclaración clave queda bajo «Guardar».
- Prevención: plazos sin predeterminado ni rango.
- Impuestos: «IVA» como sección y como tarjeta; texto repetido en bajada y tarjeta (también IEC); fila Rige desde/IVA/Nota desalineada; «Agregar vigencia» siempre abierto; columnas de las 3 tablas de historial no alineadas; «Migrado desde system_settings».
- Compras: columna de la insignia sin encabezado; «Guardar reglas» parece guardar también la matriz; «Permiso requerido» muestra el código.
- Mantención: título y etiqueta «Umbral de «Próxima»» repetidos; Guardar dentro de la tarjeta (en las demás va afuera).
- Analítica: «Hoy: 60 %» repetido junto al valor.
- Alertas: el aviso de documentos de flota se edita en Catálogos de flota, no aquí; nota repetida bajo el botón.
- Informe de flota (referencia de diseño): formato «De fábrica 5 · rango 1 a 30» distinto del resto; «Episodios en el detalle (episodios)»; Guardar bajo la columna izquierda no deja claro si guarda Umbrales.
- Configuración: dirección en input de una línea, cortada; N° de adherente dentro de «Datos de empresa para OC»; «Opcional.» bajo 6 campos; Guardar bajo la columna derecha.
- Módulos: 7229 px en una lista, sin buscador ni grupos; insignias «Activo» y «Requiere permiso» del mismo verde; «Requiere permiso / Visible y operativo» repetidos en cada fila; submódulo con el mismo nombre que el módulo.
- Lector de letra: «Del servidor (.env)» 4 veces; «por millón de tokens Del servidor (.env)» pegado; aviso nombra `DTE_SETTINGS_KEYRING`; «Alto es el recomendado» con valor Medio sin señal; llave grisada sin motivo junto al campo; botón «Configurar» sin relleno siendo la única acción.

## L2 · Integraciones y sistema

- Inicio: severidades invertidas (Sin respaldo/Correo inactivo/Sin volumen neutras; «DTE atrasada» en ámbar); «DTE atrasada» contradice «no habilitada»; tarjetas sin enlace a su pantalla; columnas de alturas muy distintas con hueco; en teléfono las 4 tarjetas ocupan ~540 px.
- Respaldos: números sueltos sin etiqueta («3», «30», «36», «30»); «Snapshot en el disco del servidor ()»; la alarma 3 veces; no se ve cómo se guarda; hora en UTC con la de Chile como nota; «path», «bind mount»; referencia a Almacenamiento sin enlace; dos botones rellenos compitiendo.
- Almacenamiento: inputs de 1560 px; «Guardar configuración» deshabilitado sin motivo; radio de destino al extremo derecho; a 390 px «Backend activo» en una columna de ~100 px (11 líneas); «Probar conexión» antes de «Guardar» (prueba lo guardado); usted/tú; tres avisos antes de un checkbox deshabilitado; «0 por subir»/«0 pendientes».
- Correo: menú «Correo SMTP» pero configura Brevo/Resend; aviso de llavero repetido; «Del servidor (.env)»; 4 botones Guardar; «Guardar clave» deshabilitado sin motivo; estado dicho 3 veces; «Remitente (From)»; checkbox global con su propio Guardar.
- DTE: 4 avisos (dos iguales, dos contradictorios); historial «2026-07» vs selector «Noviembre de 2026»; selector de mes sin etiqueta junto a «Forzar re-sincronización»; «Sincronizar ahora» activo estando deshabilitada; tabla cortada a 390; «(CodEmp)», «(importer)», «(ms)».
- Talana: aviso «no está habilitada» vs vacíos «corre todos los días a las 06:30»; 3 vacíos iguales con «Ver trabajadores»; «Sin corridas todavía · Sin datos descargados» sueltos; «Solo lectura» vs «sólo»; «token»; pestañas cortadas a 390.
- Seguridad: «No hay claves registradas» dos veces; «clave» suena a contraseña; columna «OK»; «Purgar bloqueos expirados» activo sin nada que purgar.
- Notificaciones: sin filtros para 170 registros; «(90d)»; «OT OT-…»; títulos cortados; «Purgar» destructivo con botón neutro.
- Auditoría: fechas con el control nativo «mm/dd/yyyy»; Código/ID cortado; entidad en crudo («Risk legal risk miper»); Motivo desalineado; plurales; «Filtrar» vs «Limpiar» sin jerarquía.
- Folios: sólo prefijo (GDI, ENT…) sin nombre del documento; «Última actualización» toda «—»; «Corregir» diminuto.
- Plantillas: editar/restaurar sin `runFormAction` (`template-list.tsx:128,141`): si la red falla se pierde lo escrito; vacío en ámbar; «cuerpo HTML».

## L3 · Personas y acceso

- Usuarios: «Nuevo usuario» abre con 25 roles llenando la primera vista, sin nombre/correo a la vista, y «Crear usuario» deshabilitado sin decir qué falta; «Invitar usuario» más angosto y corta los roles («Comité Paritario de Higiene y Se…»); editar dice «Modificar datos de X» pero sólo cambia roles y faenas; faenas con código repetido («Biodiversa BIODIVERSA»); sin filtro por rol/estado; avatares «AE» iguales; fila propia con «Mi perfil»; «Invitaciones enviadas» al final; a 1024 px la tabla esconde acciones.
- Roles: con el formulario vacío sólo marca «Identificador interno» con «Ingresa un nombre de rol»; «Etiqueta» obligatoria sin error; el error reemplaza la ayuda; identificador antes que etiqueta; identificador editable en rol en uso (D4); «1 usuario tiene este rol» dos veces; permisos en una lista de ~300 px en negrita; columna Slug; slugs partidos a 390; insignia «Faena/Global» sin leyenda.
- Cargos: «Nuevo registro» abre menú con las dos opciones sin importar la pestaña; código antes que nombre; código editable con 4 trabajadores (D4); licencias cortadas («…de más de 3.5…»); `drives_vehicle`/`operates_equipment` a la vista; «trabajador(es)»; columna «Excepciones» sin explicar; hueco entre Estado y acciones.
- Trabajadores: orden no natural (1, 10, 11… 2); «Sin cargo 33» muestra filas con cargo; encabezado desarmado a 1440; «Al día» suelto; cargo obligatorio preseleccionado «Sin clasificar (SIN-CLASIFICAR)»; RUT con formato dos veces; tallas con «—» y hueco en la grilla; importar con «Cancelar» sin borde, remite a un botón tapado, sin plantilla; «Seleccionar todos (33)» lejos del encabezado; tarjetas de ~190 px a 390.
- Suplencias: error en franja detrás del diálogo; sin asteriscos; «(R7)» en el título; no está en el menú ni en el inicio (D6); dos botones de crear («+ Nueva suplencia» y «Crear suplencia»); titular/ausente/suplente; «Vigencia inicial (días)» con «30 días (1 mes)».
- Centros de costo: referencia de buena validación; a 390 iconos sin texto e interruptor «encendido».

## L4 · Bodega y equipos

- Productos: dos triángulos de advertencia por producto sin explicar; íconos de acción desalineados entre filas; «Activo» pegado al lápiz; selector «Talla: S» en la celda; «Gestionar categorías (4)» abre «Nueva categoría» (igual a «Nueva categoría»), no la lista; precio vacío con «–» y «—»; «Approved» y «Importaciones recientes» sin contexto; «Siguiente» deshabilitado sin decir que falta Categoría; diálogo con scroll interno sin señal; asistente (Información/Atributos/Proveedor) vs pestañas de editar (General/Talla y otros atributos/Proveedor); «Proveedor — Proveedor preferido»; subtítulos distintos entre diálogo y página /nuevo; «Slug» en Nueva categoría; Inactivos vacía con «Seleccionar todo»; H1 y ruta cortados; Nuevo producto (página) con franja de botones más ancha que el formulario.
- Familias EPP: `/admin/epps` duplica `/admin/productos/familias` (D5); dos estilos de pestañas; selector editable en la tabla; editar titulado sólo con el nombre y sin campo Tipo; ayuda de «Vida útil» bajo el checkbox; jerga «deduplica»; triángulo e íconos sin texto en escritorio; «Dadas de baja» con el banner de sin clasificar; «Revisar sugerencias» y chip «Cabeza» sin explicar.
- Revisión de importación EPP: a 390 «4 filas · 2 por resolver» pero la tabla sin filas; filtros sin conteo.
- Contenedores: buscador y filtros en dos filas; tabla cortada a 390 («CT-/E2E-/001»); sin «Cancelar»; «Vigente» como casilla sin texto con estilo nativo azul; faena preseleccionada «Biodiversa» (la primera, no la activa); «Observaciones» de una línea; ficha sin acciones, «Versión del registro 1», «Estado actual» repite el código.
- Equipos de servicio: «Tipo» texto libre «sin tildes» y la lista muestra «Monogás»; «equipo» vs «instrumento»; ficha de 320 px a la izquierda, sin acciones, vacío repetido.
- Inventario de faena: «Sin extintor asignado» fijo aunque sea botiquín; cada brecha 3 veces; «Asignar reemplazo» sin activo previo; Importar más ancho, «Generar preview», «huella», «transaccional», «padrón», sin Cancelar; Nuevo recurso con fechas cortadas («Seleccionar fe…»), «Tipo histórico», «Vence» sin objeto, sin Cancelar; faena preseleccionada «Biodiversa»; indicadores apilados a 390 y tabla cortada; borde verde superior único en la ficha; «Por clasificar» en negrita como dato; aviso «Clasifícala…» sin enlace.
- Desviaciones: línea vertical tras la primera columna; único con botón «Columnas» (aparece también a 390 sobre tarjetas); descripción de 3 líneas repetida; «instrumento» sin explicar.

## L5 · Flota, faenas y proveedores

- Faenas: «11 Inactivas» vs pestaña «Cerradas 11»; «Tipo y alias» + lápiz + interruptor en tres estilos; «Código» con asterisco pero «Se auto-genera»; Región/Comuna texto libre; «Cargo del administrador de contrato» críptico; selector Cómodo/Compacto sólo en Cerradas; a 390 sin filtro e íconos diminutos.
- Ficha de faena: sólo «no tiene contratos», sin código, región ni sus equipos; dos «Nuevo contrato» en el vacío; Desde/Hasta sin decir si son opcionales; «se editan en Facturación» sin enlace.
- Catálogos de flota (portada): «Viajes y consumo» es un informe; «Proveedores» y «Proveedores de combustible» separados; subítems sin ícono y otra sangría; formulario «Parámetros administrativos» indistinguible de las tarjetas.
- Vehículos: crear ≠ editar (Marca libre vs lista; Código opcional vs obligatorio; patente sin formato ni «Sin patente»; hueco al pie); «Modificar GR-04» (código) vs patente en la tabla; errores técnicos de zod; encabezado desarmado; importar con ayuda densa («CODIGO», sin plantilla); sin filtros por faena/tipo para 125; dos columnas de estado; «Activo» pegado al lápiz; Inactivos con «Seleccionar todo»; tarjetas de ~220 px con «Responsable —».
- Estanques: sin asteriscos; ayuda TAE en negrita y sin explicar la sigla; capacidad «19354» vs «19.354 L»; foco en la X; tabla cortada a 390; columnas no ordenables.
- Productos de combustible: Categoría preseleccionada «Otro»; título «Nuevo producto combustible»; códigos en inglés; tabla cortada a 390; hueco en la tabla; columnas no ordenables.
- Tipos de equipo: «Orden» sin ayuda; tipo/familia mezclados; obligatorios con valores por defecto; slugs (`camion_3_4`) a la vista; tabla cortada a 390; hueco; no ordenables.
- Propietarios: «minimo» sin tilde; ayuda con nombres de empresas; «Tercero» por defecto; frase ambigua al desactivar; íconos sin texto a 390.
- Proveedores de combustible: «Proveedor general» con «Crear o resolver por RUT» como valor aun vinculado; jerga «identidad», «resolver», «maestro general»; «Email» vs «Correo»; RUT con puntos vs sin; botón crear en el cuerpo.
- Proveedores: RUT con puntos al editar vs ayuda «12345678-9»; «Razón social» → «Nombre requerido»; 11 campos en una columna con scroll; importar remite a un botón tapado, «La columna ID determina…»; a 390 el primario bajo los secundarios y «1 proveedores…».

## L6 · Catálogos de prevención y TI

- PDTP: «Programas activos» con estados en inglés (`in_review`, `draft`, `active`) e incluye borradores; slugs en Hojas del programa (`pdtp_general`, `pdtp-draft-e2e`); «–» vs «—»; «Nuevo» → «¿Qué quieres crear?» con «Identidad de catálogo» sin depender de la pestaña; títulos de sección repetidos; «sigue el enlace» sin decir cuál; 3 acciones apiladas por fila; a 390 la cuarta pestaña fuera y una etiqueta «Detalle» vacía.
- Taxonomía SST: un error por vez; slug antes que nombre, «snake_case», «Código» vs «Slug» para lo mismo; slug deshabilitado al editar sin motivo; «Nuevo tipo» largo con jerga (acuse, RIOHS, PDTP); «⋯» sin etiqueta a 390; dos buscadores.
- Escenarios: envío vacío → aviso genérico duplicado y Nombre sin marcar; mismo subtítulo en crear y editar; clasificación sin editar ni explicar; «Desactivar» con borde en 23 filas; columna Uso partida.
- Tipos de activo TI: «4 activo(s)», «Sin specs técnicas»; ayuda de prefijo de 2 líneas.

## Estado tras las correcciones (2026-12-19, rama `admin-ui-correcciones`)

Fase 0 (4e97c9b71), líneas L1–L6 (be5072d4f…a3085e7b5), piezas compartidas (d601ce0bc), MIPER al renombrar o fusionar un cargo (151680e18) y specs (023acea3d).

Verificación:
- typecheck y lint sin errores.
- 274 archivos de prueba unitaria (10.856 pruebas) y 8 PGlite (119 pruebas) de lo tocado, en verde.
- E2E de 23 specs de admin en un worktree desechable: 382 pasan en la primera corrida. Las fallas se repitieron con 1 worker: 3 eran cruces de datos entre workers. 5 eran specs desactualizados (uno de ellos ya roto en `main` por 3d6a164b1); corregidos, 24/24.
- Recorrido de 58 pantallas: 0 errores de consola, 0 respuestas ≥400, 99 enlaces sanos, axe sin violaciones.
- En Parámetros, ningún valor fuera de rango ni vacío se guarda: cada campo muestra su error, sin globo del navegador.
- Revisión Opus de D4 sin bloqueantes.

Tanda 2 (2026-12-20, 5752d5610…92f46c70b): cerrados los pendientes de arriba.
- Foco inicial al primer campo en escritorio y al panel en pantallas táctiles, nunca a la X.
- `Field` con ayuda y error a la vez; `ChoiceChips` sin recortar; pestañas desplazables a 390 px.
- Aviso de contenido por bajar en `SheetBody` y `DialogFooter`; menú lateral en dos líneas.
- `CatalogRowActions` en menú «⋯»; «Activar» en todos los catálogos.
- Plantilla Excel en cada importador; contratos sin validación nativa y con errores por campo en Facturación.
- «OT-BIO-0001» sin «OT OT-»; roles PDTP con su nombre.
- Región de faena en lista fija y comuna con sugerencias.
- D4: plantillas y diferencias de la Base validan sus capacidades, el uso cuenta la versión vigente sin las retiradas, y hay bloqueos de fila.

Verificación de la tanda 2:
- typecheck y lint sin errores.
- 925 archivos de prueba unitaria (17.605 pruebas) y PGlite de lo tocado, en verde.
- Revisión Opus sin bloqueantes; sus importantes, corregidos.
- E2E completa: 1.265 pasadas. De las 23 fallidas, 15 pasan con un solo worker (cruces de datos entre workers). 4 eran specs desactualizados: dos ya fallaban en `main`; están corregidos y en verde. Las otras 4 ya fallaban en `main` (verificado sobre `b66460c5e`).

Siguen abiertos, fuera de esta revisión:
- Specs de `main` que ya fallaban: `indicadores-mantencion` (una cifra de menos en «Pautas y disponibilidad»), `mantencion-3b-pautas` (depende de los equipos de otro spec), `mantencion-historico` (conteo de importación) y `pdf-exports` (PDF de OC de 249 KB contra un límite de 120 KB).
- `Combobox` mide 32 px y los campos 34–36 px: es una decisión de diseño de toda la plataforma.
- Capacidades inactivas en plantillas PDTP (se aceptan; el padrón queda vacío) y auditoría de capacidades sin el código anterior (revisión Opus, M1 y M6).
- Antes de desplegar: consultar en producción si la última versión de la Base 2026 nombra un código de capacidad que ya no existe. Si lo hace, crear el programa 2027 desde la Base quedará bloqueado.
