/**
 * Inventario de rutas de `module-toggles.ts`: qué módulo y submódulo es dueño de
 * cada ruta que no aparece literalmente en la navegación, y a qué submódulo
 * deriva cada permiso. Son datos; la lógica de toggles vive en module-toggles.ts.
 */
export interface RouteOwnerRule {
  moduleId: string
  /** href canónico que administra el toggle de submódulo. */
  submoduleHref?: string
  prefix?: string
  pattern?: RegExp
}

/**
 * Rutas operativas que no aparecen literalmente en navegación. Mantener este
 * inventario junto a las regresiones de cobertura: el menú no es un mapa de
 * autorización y los endpoints/jobs tampoco deberían depender de él.
 */
export const ROUTE_OWNER_ALIASES: RouteOwnerRule[] = [
  // Peajes: el cron calcula las pasadas y pide la consulta mensual para todas sus pantallas, así que sólo lo corta
  // el interruptor del módulo; lo mismo sus rutas de API.
  { moduleId: "peajes", prefix: "/api/peajes" },
  { moduleId: "peajes", prefix: "/api/cron/fleet-tolls" },
  // Mandantes: el portal (`/portal`), que no está en el menú, y los archivos de los informes por los dos lados.
  { moduleId: "mandantes", prefix: "/portal" },
  { moduleId: "mandantes", prefix: "/api/portal" },
  { moduleId: "mandantes", prefix: "/api/mandantes" },
  // Recursos Humanos: lo que cada persona ve de sí misma en el teléfono, sus archivos y sus tareas programadas. Los
  // usan varias pantallas del módulo, así que sólo los corta el interruptor del módulo.
  { moduleId: "rrhh", prefix: "/mi" },
  { moduleId: "rrhh", prefix: "/api/rrhh" },
  { moduleId: "rrhh", prefix: "/api/cron/rrhh-diario" },
  { moduleId: "rrhh", prefix: "/api/cron/rrhh-comprobantes" },
  // Administración no declara navegación en su manifest; toda su superficie
  // comparte un único toggle, salvo la puerta de recuperación exacta.
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/admin" },

  // Evaluaciones SST: alta, detalle y ficha de trabajador son aliases del item.
  { moduleId: "sst", submoduleHref: "/prevencion/evaluaciones", prefix: "/prevencion/nueva" },
  { moduleId: "sst", submoduleHref: "/prevencion/evaluaciones", prefix: "/sst" },
  { moduleId: "sst", submoduleHref: "/prevencion/evaluaciones", prefix: "/prevencion/trabajador" },
  // Pestaña «Sin información de riesgos» de Evaluaciones SST y su impreso (art. 15 DS 44).
  { moduleId: "sst", submoduleHref: "/prevencion/evaluaciones", prefix: "/prevencion/informacion-riesgos" },
  { moduleId: "sst", submoduleHref: "/prevencion/evaluaciones", pattern: /^\/prevencion\/[^/]+$/ },

  // Superficies públicas (PWA sin sesión) y APIs autenticadas/públicas.
  { moduleId: "ppa", submoduleHref: "/prevencion/ppa", prefix: "/ppa" },
  // INC-001: canal público de reporte de incidentes (sin sesión), gobernado
  // por el mismo toggle que el módulo de Incidentes que lo tría.
  { moduleId: "prevention", submoduleHref: "/prevencion/incidentes", prefix: "/reportar-incidente" },
  // CAP-002/PER-002: vía de acuse sin cuenta. Cada rama pertenece al submódulo
  // que emite el acuse, para que apagar Capacitación o Permisos también cierre
  // su enlace público y no queden puertas fuera del inventario.
  { moduleId: "prevention", submoduleHref: "/prevencion/capacitacion", prefix: "/acuse/capacitacion" },
  { moduleId: "prevention", submoduleHref: "/prevencion/permisos", prefix: "/acuse/permiso" },
  // Fallback del segmento dinámico `/acuse/[kind]/...`: cualquier rama que no
  // sea una de las dos anteriores pertenece igualmente a Prevención y nunca
  // debe quedar fuera del inventario.
  { moduleId: "prevention", prefix: "/acuse" },
  // Formulario en terreno por QR (PWA pública) y su API: se registran cargas,
  // así que apagar «Cargas» también apaga el formulario.
  { moduleId: "combustibles", submoduleHref: "/combustibles/cargas", prefix: "/tae" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/cargas", prefix: "/api/tae" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/fuentes", prefix: "/api/combustibles/import" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/cargas", prefix: "/api/combustibles/cargas" },
  // URL de antes del rediseño (2026-10-31): sus páginas puente redirigen, y su
  // interruptor es el de la sección a la que llegan.
  { moduleId: "combustibles", submoduleHref: "/combustibles/cargas", prefix: "/combustibles/bitacora" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/cargas", prefix: "/combustibles/tae" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/cargas", prefix: "/combustibles/control/registrar" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/cuadratura", prefix: "/combustibles/tae/conciliacion" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/cuadratura", prefix: "/combustibles/control/sellos" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/cuadratura", prefix: "/combustibles/ciclo" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/cuadratura", prefix: "/combustibles/sellos" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/fuentes", prefix: "/combustibles/tae/importar" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/fuentes", prefix: "/combustibles/importar" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/fuentes", prefix: "/combustibles/control/importar" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/consumo", prefix: "/combustibles/control" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/consumo", prefix: "/combustibles/analisis" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/consumo", prefix: "/combustibles/reportes" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/revisar", prefix: "/combustibles/revision" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/revisar", prefix: "/combustibles/anomalias" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/revisar", prefix: "/combustibles/control/revision" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/ajustes", prefix: "/combustibles/anomalias/reglas" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/ajustes", prefix: "/combustibles/control/configuracion" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/pagos", prefix: "/combustibles/facturas" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/pagos", prefix: "/combustibles/cuenta-corriente" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/pagos", prefix: "/combustibles/nueva" },
  { moduleId: "flota", submoduleHref: "/flota", prefix: "/api/flota" },
  // Mantención de equipos: la app del mecánico (PWA) y sus APIs, incluidas las
  // de sincronización que autentican con credencial de dispositivo.
  // La app del mecánico no está en el menú (es una PWA aparte): su ruta, su login
  // y su sincronización cuelgan del mismo submódulo que los Registros.
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/registros", prefix: "/m/mantencion" },
  // Órdenes de trabajo: sus operaciones desde el teléfono y el PDF dependen del
  // submódulo de OT. Van antes de los prefijos genéricos de /api/mantencion.
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/ot", prefix: "/api/mantencion/sync/ot" },
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/ot", prefix: "/api/mantencion/ot" },
  // Los pedidos del mecánico a su jefatura (pedir una OT «por asignar») nacen de una OT y se resuelven en la bandeja de OT: cuelgan del
  // mismo submódulo. Con el prefijo genérico de sync, apagar las OT dejaba al mecánico pidiendo órdenes que nadie vería.
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/ot", prefix: "/api/mantencion/sync/solicitudes" },
  // Notas de pedido desde el teléfono: su submódulo propio. Con el prefijo genérico de sync, apagar
  // Notas de pedido dejaba al mecánico creando notas que nadie veía en el PC (UI4-1).
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/notas-pedido", prefix: "/api/mantencion/sync/notas-pedido" },
  // El taller (novedad «sigue» / «ya salió») no tiene submódulo propio: cuelga de Registros, como el
  // registro al que se refiere. Su prefijo queda explícito para que no dependa del genérico de sync.
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/registros", prefix: "/api/mantencion/sync/taller" },
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/registros", prefix: "/api/mantencion/sync" },
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/registros", prefix: "/api/mantencion/dispositivo" },
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/registros", prefix: "/api/mantencion" },
  // «Ir a…» con un folio (`/mantencion/ir?folio=`) lleva a una OT, un registro o una nota: no es
  // de ningún submódulo y depende sólo del módulo (cada ficha de destino aplica su propio interruptor).
  // Sin esto caía en el fallback de abajo y apagar el Panel lo bloqueaba.
  { moduleId: "mantencion_equipos", prefix: "/mantencion/ir" },
  // Fallback: la portada y cualquier rama futura bajo /mantencion. Los prefijos
  // de los ítems de navegación son más largos y ganan por orden.
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/panel", prefix: "/mantencion" },
  { moduleId: "warehouse", submoduleHref: "/bodega", prefix: "/api/bodega" },
  { moduleId: "deliveries", submoduleHref: "/entregas", prefix: "/api/entregas" },
  // Módulo TI: fotos y adjuntos sirven evidencia de asignaciones/actas.
  { moduleId: "ti", submoduleHref: "/ti", prefix: "/api/ti" },
  { moduleId: "ti", submoduleHref: "/ti", prefix: "/api/cron/ti-alerts" },
  // Sirve exclusivamente evidencia de entregas (ver S-08 en el handler).
  { moduleId: "deliveries", submoduleHref: "/entregas", prefix: "/api/attachments" },
  // Las facturas tienen toggle propio. Debe ir antes del owner general de
  // Facturación para que apagar sólo Facturas también cierre su API directa.
  { moduleId: "billing", submoduleHref: "/facturacion/facturas", prefix: "/api/facturacion/facturas" },
  { moduleId: "billing", submoduleHref: "/facturacion", prefix: "/api/facturacion" },
  { moduleId: "purchasing", submoduleHref: "/compras", prefix: "/api/purchase-orders" },
  { moduleId: "reports", submoduleHref: "/reportes", prefix: "/api/reportes" },
  { moduleId: "warehouse", submoduleHref: "/seguimiento", prefix: "/api/bodega/trazabilidad" },
  { moduleId: "warehouse", submoduleHref: "/seguimiento", prefix: "/api/trazabilidad" },
  // Trazabilidad se mudó bajo Bodega y `/trazabilidad/*` quedó como
  // redirección; el 2026-10-05 pasó a Adquisiciones como `/seguimiento`
  // (auditoría UI/UX), y el dueño de estos prefijos es ahora ese ítem. Las páginas legadas siguen siendo superficie del módulo: sin
  // esto quedaban fuera del inventario y el toggle no las alcanzaba. El prefijo
  // de la API ya estaba; faltaba el de las páginas.
  { moduleId: "warehouse", submoduleHref: "/seguimiento", prefix: "/trazabilidad" },
  { moduleId: "feedback", submoduleHref: "/soporte", prefix: "/api/soporte" },
  { moduleId: "repuestos", prefix: "/api/repuestos" },
  { moduleId: "servicios", prefix: "/api/servicios" },
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/admin" },
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/backups" },
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/dte-portal" },

  // Endpoints de Prevención: primero los owners específicos y al final el fallback.
  { moduleId: "ppa", submoduleHref: "/prevencion/ppa", prefix: "/api/prevencion/ppa" },
  { moduleId: "prevention", submoduleHref: "/prevencion/pdtp", prefix: "/api/prevencion/pdtp" },
  { moduleId: "prevention", submoduleHref: "/prevencion/capacitacion", prefix: "/api/prevencion/capacitacion" },
  { moduleId: "prevention", submoduleHref: "/prevencion/capa", prefix: "/api/prevencion/capa" },
  // Subida y descarga de la evidencia de campañas. Campañas no tiene item de
  // navegación propio —se controlan dentro de Capacitación—, así que el owner
  // es el mismo href al que ya resuelve el permiso `prevention:campaign:*`:
  // apagar ese submódulo tiene que cerrar el endpoint y el permiso a la vez.
  { moduleId: "prevention", submoduleHref: "/prevencion/capacitacion", prefix: "/api/prevencion/campanas" },
  // El mapa de riesgos se trasladó a CGRD (2026-09-22). El par href/prefijo viaja
  // junto con la ruta: si la API se quedaba bajo /api/prevencion/miper, apagar el
  // submódulo MIPER habría roto una pantalla del CGRD. El orden respecto de la
  // entrada de abajo no decide nada — el array se ordena por longitud de prefijo.
  { moduleId: "prevention", submoduleHref: "/prevencion/cgrd/mapa", prefix: "/api/prevencion/cgrd/mapa" },
  { moduleId: "prevention", submoduleHref: "/prevencion/cgrd", prefix: "/api/prevencion/cgrd" },
  // Subida y descarga del acta de un simulacro. Apagar Emergencias tiene que
  // cerrar el endpoint y el permiso a la vez: si no, la evidencia del módulo
  // apagado sigue siendo alcanzable por URL.
  { moduleId: "prevention", submoduleHref: "/prevencion/emergencias", prefix: "/api/prevencion/emergencias" },
  // Subida y descarga de la evidencia de las casillas de alcotest, por el mismo
  // motivo: apagar Alcotest tiene que cerrar el endpoint junto con el permiso.
  { moduleId: "prevention", submoduleHref: "/prevencion/alcotest", prefix: "/api/prevencion/alcotest" },
  { moduleId: "prevention", submoduleHref: "/prevencion/documentacion", prefix: "/api/prevencion/documentacion" },
  // Carpeta de fiscalización o mandante (Tanda 2, GOB-05): arma lo que ya vive en
  // Documentación. Sin este alias la pantalla caería en el patrón de una sola
  // capa de Evaluaciones SST o en el inicio de Prevención.
  { moduleId: "prevention", submoduleHref: "/prevencion/documentacion", prefix: "/prevencion/carpeta" },
  { moduleId: "prevention", submoduleHref: "/prevencion/documentacion", prefix: "/api/prevencion/carpeta" },
  // Tramitación del RIOHS y constancias de sus exenciones (Tanda 1, GOB-02/03).
  { moduleId: "prevention", submoduleHref: "/prevencion/documentacion", prefix: "/api/prevencion/riohs" },
  // Certificados y nóminas de cursos (art. 16 y art. 13 DS 44).
  { moduleId: "prevention", submoduleHref: "/prevencion/capacitacion", prefix: "/api/prevencion/cursos" },
  // Firmas: las usan el art. 15 (Evaluaciones SST), cursos y el acuse del RIOHS. El handler
  // exige alguno de SIGNATURE_CAPTURE_PERMISSIONS; sólo el módulo de Prevención la apaga.
  { moduleId: "prevention", prefix: "/api/prevencion/firmas" },
  { moduleId: "prevention", submoduleHref: "/prevencion/documentacion", prefix: "/api/prevencion/archivos-sensibles" },
  { moduleId: "prevention", submoduleHref: "/prevencion/epp-preventivo", prefix: "/api/prevencion/epp" },
  { moduleId: "prevention", submoduleHref: "/prevencion/incidentes", prefix: "/api/prevencion/incidentes" },
  // Casos reservados es la superficie de Privacidad —igual que su override de
  // permiso—, no de Incidentes: apuntarlo a Incidentes hacía que el toggle de
  // ruta y el de permiso se contradijeran.
  // Casos reservados (Ley Karin) tienen ítem propio en el menú desde la Tanda 2.
  { moduleId: "prevention", submoduleHref: "/prevencion/casos-reservados", prefix: "/api/prevencion/casos-reservados" },
  // Tanda 2: respaldo de la difusión semestral (Ley Karin), evidencia del CPHS y del Delegado, y del experto.
  { moduleId: "prevention", submoduleHref: "/prevencion/casos-reservados", prefix: "/api/prevencion/karin" },
  // Subida y descarga del acta de coordinación con contratistas (art. 20 DS 44): apagar
  // Coordinación cierra el endpoint y el permiso a la vez.
  { moduleId: "prevention", submoduleHref: "/prevencion/coordinacion", prefix: "/api/prevencion/coordinacion" },
  { moduleId: "prevention", submoduleHref: "/prevencion/cphs", prefix: "/api/prevencion/cphs" },
  { moduleId: "prevention", submoduleHref: "/prevencion/departamento", prefix: "/api/prevencion/departamento" },
  // Tanda 3: sustancias y lodos tienen ítem propio; el riesgo grave e inminente
  // cuelga del plan de emergencia (art. 19 inc. final DS 44). Izaje y calor van
  // bajo /api/prevencion/permisos y /api/prevencion/higiene.
  { moduleId: "prevention", submoduleHref: "/prevencion/sustancias", prefix: "/api/prevencion/sustancias" },
  { moduleId: "prevention", submoduleHref: "/prevencion/emergencias", prefix: "/api/prevencion/riesgo-inminente" },
  { moduleId: "prevention", submoduleHref: "/prevencion/emergencias", prefix: "/prevencion/riesgo-inminente" },
  { moduleId: "prevention", submoduleHref: "/prevencion/indicadores-material-ambiental", prefix: "/api/prevencion/indicadores-material-ambiental" },
  { moduleId: "prevention", submoduleHref: "/prevencion/indicadores", prefix: "/api/prevencion/indicadores" },
  // Auditorías e inspecciones comparten estos endpoints. El owner exacto se
  // determina en el handler después de autenticar y cargar el kind real; el
  // proxy sólo aplica aquí el toggle del módulo Prevención.
  { moduleId: "prevention", prefix: "/api/prevencion/inspecciones" },
  { moduleId: "prevention", submoduleHref: "/prevencion/miper", prefix: "/api/prevencion/miper" },
  { moduleId: "prevention", submoduleHref: "/prevencion/permisos", prefix: "/api/prevencion/permisos" },
  { moduleId: "prevention", submoduleHref: "/prevencion/privacidad", prefix: "/api/prevencion/privacidad" },
  { moduleId: "prevention", submoduleHref: "/prevencion/requisitos-legales", prefix: "/api/prevencion/requisitos-legales" },
  { moduleId: "prevention", submoduleHref: "/prevencion/higiene", prefix: "/api/prevencion/salud" },
  // Subida del informe de laboratorio que respalda una medición de exposición.
  { moduleId: "prevention", submoduleHref: "/prevencion/higiene", prefix: "/api/prevencion/higiene" },

  // Automatizaciones: el secreto se valida en el handler antes de consultar el toggle.
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/cron/backup-health" },
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/cron/backup-report" },
  // Documentos generados → Cloudreve: se configura en Administración › Almacenamiento.
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/cron/generated-documents-archive" },
  // Purga de notificaciones leídas: el plazo se configura en Administración › Notificaciones.
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/cron/notifications-retention" },
  // Aviso diario de OC atrasadas: el handler ya consulta `/compras`, pero sin esta entrada la
  // ruta del cron quedaba fuera del inventario y el toggle no la alcanzaba por sí mismo.
  { moduleId: "purchasing", submoduleHref: "/compras", prefix: "/api/cron/purchase-orders-overdue" },
  { moduleId: "billing", submoduleHref: "/facturacion/sincronizacion", prefix: "/api/cron/billing-sales-sync" },
  { moduleId: "billing", submoduleHref: "/facturacion/sincronizacion", prefix: "/api/cron/chipax-sync" },
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/cron/dte-portal-sync" },
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/cron/dte-sync-health" },
  // Sincronización diaria de trabajadores con Talana: es Administración › Trabajadores.
  { moduleId: "admin", submoduleHref: "/admin", prefix: "/api/cron/talana-workers-sync" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/revisar", prefix: "/api/cron/fuel-anomaly-detection" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/fuentes", prefix: "/api/cron/fuel-copec-sync" },
  // Telemetría VisionLink: es una fuente de datos más (motor en vacío de Consumo).
  { moduleId: "combustibles", submoduleHref: "/combustibles/fuentes", prefix: "/api/cron/fuel-visionlink-sync" },
  // Tramos de VisionLink por hora (turnos y ralentí): la misma fuente, corrida liviana de cada hora.
  { moduleId: "combustibles", submoduleHref: "/combustibles/fuentes", prefix: "/api/cron/fuel-visionlink-hourly" },
  { moduleId: "combustibles", submoduleHref: "/combustibles/pagos", prefix: "/api/cron/fuel-statement-notifications" },
  { moduleId: "feedback", submoduleHref: "/soporte", prefix: "/api/cron/feedback-sla-reminders" },
  { moduleId: "flota", submoduleHref: "/flota/monitoreo", prefix: "/api/cron/fleet-onway-retention" },
  // GC de fotos de mantención que nunca llegaron a un registro (huérfanas > 7 días).
  { moduleId: "mantencion_equipos", submoduleHref: "/mantencion/registros", prefix: "/api/cron/mantencion-fotos-huerfanas" },
  { moduleId: "flota", submoduleHref: "/flota/monitoreo", prefix: "/api/cron/fleet-onway-sync" },
  // Wialon es la segunda fuente de Monitoreo GPS; apagar Flota detiene también
  // su refresco, igual que OnWay.
  { moduleId: "flota", submoduleHref: "/flota/monitoreo", prefix: "/api/cron/fleet-wialon-sync" },
  // Informe diario de flota (07:00): resume el GPS y el ralentí del día anterior. Con Flota o su Monitoreo GPS apagados
  // no hay de qué informar, igual que se detienen las sincronizaciones de OnWay y Wialon.
  { moduleId: "flota", submoduleHref: "/flota/monitoreo", prefix: "/api/cron/fleet-daily-report" },
  // Refresco en vivo que pide la propia página de Monitoreo GPS.
  { moduleId: "flota", submoduleHref: "/flota/monitoreo", prefix: "/api/flota/monitoreo" },
  { moduleId: "warehouse", submoduleHref: "/seguimiento", prefix: "/api/cron/operational-integrity-scan" },
  // TRZ-001: el segundo libro de integridad, el que cubre entregas contra
  // recepción en faena.
  { moduleId: "warehouse", submoduleHref: "/seguimiento", prefix: "/api/cron/traceability-integrity-scan" },
  /*
   * FLO-002, MIP-001 y PRI-001 comparten una corrida porque son el mismo
   * trabajo sobre tres tablas. Eso deja una ruta que no pertenece a un solo
   * módulo: se ancla en Prevención, que aporta dos de los tres barridos, y cada
   * barrido consulta sus propios permisos. Apagar Prevención silencia también
   * el aviso de documentos de flota — es la contrapartida de agruparlos, y se
   * anota aquí para que sea una decisión visible y no una sorpresa.
   */
  { moduleId: "prevention", submoduleHref: "/prevencion", prefix: "/api/cron/deadline-reminders" },
  { moduleId: "analytics", submoduleHref: "/analitica", prefix: "/api/cron/operational-metric-snapshots" },
  { moduleId: "analytics", submoduleHref: "/analitica", prefix: "/api/cron/operational-snapshot-health" },
  { moduleId: "prevention", submoduleHref: "/prevencion/pdtp", prefix: "/api/cron/pdtp-evidence-gc" },
  // Retención mensual de la evidencia del PDTP: mismo dueño que el GC de huérfanos.
  { moduleId: "prevention", submoduleHref: "/prevencion/pdtp", prefix: "/api/cron/pdtp-evidence-retention" },
  { moduleId: "prevention", submoduleHref: "/prevencion/pdtp", prefix: "/api/cron/pdtp-evidence-integrity" },
  { moduleId: "prevention", submoduleHref: "/prevencion/pdtp", prefix: "/api/cron/pdtp-weekly-reminders" },
  { moduleId: "prevention", submoduleHref: "/prevencion/pdtp", prefix: "/api/cron/pdtp-daily-reconcile" },
  { moduleId: "prevention", submoduleHref: "/prevencion", prefix: "/api/cron/prevention-cron-staleness" },
  { moduleId: "prevention", submoduleHref: "/prevencion/capa", prefix: "/api/cron/prevention-capa-reminders" },
  { moduleId: "prevention", submoduleHref: "/prevencion/cphs", prefix: "/api/cron/prevention-cphs-alerts" },
  { moduleId: "prevention", submoduleHref: "/prevencion/miper", prefix: "/api/cron/prevention-miper-daily-sweep" },
  { moduleId: "prevention", submoduleHref: "/prevencion/documentacion", prefix: "/api/cron/prevention-document-ack-reminders" },
  { moduleId: "prevention", submoduleHref: "/prevencion/incidentes", prefix: "/api/cron/prevention-incident-reminders" },
  { moduleId: "prevention", submoduleHref: "/prevencion/inspecciones", prefix: "/api/cron/prevention-inspection-programs" },
  { moduleId: "prevention", submoduleHref: "/prevencion/permisos", prefix: "/api/cron/prevention-permit-expiry" },
  { moduleId: "prevention", submoduleHref: "/prevencion/capacitacion", prefix: "/api/cron/prevention-training-reminders" },
  { moduleId: "sst", submoduleHref: "/prevencion/evaluaciones", prefix: "/api/cron/sst-weekly-alerts" },
]

export const PERMISSION_TARGET_OVERRIDES: Array<{ test: (permission: string) => boolean; href: string }> = [
  // Combustible: sólo permisos de escritura con un único dueño. `tae_view` no
  // lleva override: lo leen Cargas y Cuadratura, y apagar una no debe romper la otra.
  { test: (permission) => ["combustibles:tae_review", "combustibles:tae_export", "combustibles:register_load", "combustibles:register_past_load"].includes(permission), href: "/combustibles/cargas" },
  { test: (permission) => ["combustibles:tae_manage_config", "combustibles:manage_control", "combustibles:manage_anomaly_rules", "combustibles:manage_integrations"].includes(permission), href: "/combustibles/ajustes" },
  { test: (permission) => ["combustibles:tae_import", "combustibles:import", "combustibles:revert", "combustibles:sync_integrations"].includes(permission), href: "/combustibles/fuentes" },
  { test: (permission) => ["combustibles:approve_flagged", "combustibles:review_anomalies", "combustibles:resolve_anomalies"].includes(permission), href: "/combustibles/revisar" },
  { test: (permission) => permission === "combustibles:manage_statements", href: "/combustibles/pagos" },
  { test: (permission) => permission.startsWith("sst:"), href: "/prevencion/evaluaciones" },
  // Repuestos: el único ítem de menú del módulo es el catálogo (`/mantencion/repuestos`).
  // Con un solo ítem, `canonicalPermissionRoute` derivaría TODOS sus permisos a él y apagar el
  // catálogo cerraría también el pedido y la aprobación de repuestos, que viven en Solicitudes.
  // Sólo `repuestos:catalog` pertenece al submódulo; el resto sigue gobernado por el módulo.
  { test: (permission) => permission.startsWith("repuestos:") && permission !== "repuestos:catalog", href: "/solicitudes" },
  // Peajes: `peajes:manage` sólo aparece en el menú en «Perfiles», pero también consulta los portales desde
  // «Portales». Apunta a la API del módulo, que no tiene submódulo: apagar una pantalla no corta la otra.
  { test: (permission) => permission === "peajes:manage", href: "/api/peajes" },
  // Crear, asignar, ejecutar, recibir y dar conformidad no están en el menú;
  // apagar el submódulo de OT también los apaga.
  { test: (permission) => permission.startsWith("mant:ot:"), href: "/mantencion/ot" },
  { test: (permission) => permission.startsWith("ppa:"), href: "/prevencion/ppa" },
  { test: (permission) => permission.startsWith("prevention:pdtp:"), href: "/prevencion/pdtp" },
  { test: (permission) => permission.startsWith("prevention:risk:"), href: "/prevencion/miper" },
  { test: (permission) => permission.startsWith("prevention:legal:"), href: "/prevencion/requisitos-legales" },
  { test: (permission) => permission.startsWith("prevention:training:"), href: "/prevencion/capacitacion" },
  { test: (permission) => permission.startsWith("prevention:capa:"), href: "/prevencion/capa" },
  { test: (permission) => permission.startsWith("prevention:incidents:"), href: "/prevencion/incidentes" },
  { test: (permission) => permission.startsWith("prevention:permits:"), href: "/prevencion/permisos" },
  { test: (permission) => permission.startsWith("prevention:cphs:"), href: "/prevencion/cphs" },
  { test: (permission) => permission.startsWith("prevention:hygiene:") || permission.startsWith("prevention:health:"), href: "/prevencion/higiene" },
  { test: (permission) => permission.startsWith("prevention:emergency:"), href: "/prevencion/emergencias" },
  { test: (permission) => permission.startsWith("prevention:epp:"), href: "/prevencion/epp-preventivo" },
  // Las campañas del programa anual se registran en el catálogo controlado;
  // el permiso legado conserva compatibilidad, pero ya no deriva al alta libre.
  { test: (permission) => permission.startsWith("prevention:campaign:"), href: "/prevencion/capacitacion" },
  { test: (permission) => permission.startsWith("prevention:engagement:"), href: "/prevencion/coordinacion" },
  { test: (permission) => permission.startsWith("prevention:docs:"), href: "/prevencion/documentacion" },
  { test: (permission) => permission.startsWith("prevention:indicadores:"), href: "/prevencion/indicadores" },
  { test: (permission) => permission.startsWith("prevention:privacy:"), href: "/prevencion/privacidad" },
  { test: (permission) => permission.startsWith("prevention:reserved_case:"), href: "/prevencion/casos-reservados" },
  { test: (permission) => permission.startsWith("prevention:department:"), href: "/prevencion/departamento" },
  { test: (permission) => permission.startsWith("prevention:lifting:"), href: "/prevencion/permisos" },
  { test: (permission) => permission.startsWith("prevention:substances:"), href: "/prevencion/sustancias" },
  { test: (permission) => permission.startsWith("prevention:heat:"), href: "/prevencion/higiene" },
  { test: (permission) => permission.startsWith("prevention:imminent_risk:"), href: "/prevencion/emergencias" },
]
