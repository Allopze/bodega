/**
 * Archivos de test que usan @electric-sql/pglite (Postgres WASM in-memory).
 *
 * Cada uno instancia su propia BD y ejecuta migraciones completas, lo que
 * satura CPU si se ejecutan en paralelo. Se asignan a un proyecto vitest
 * separado con fileParallelism: false.
 *
 * ⚠️  Al agregar un nuevo test PGlite: agrégalo aquí para que se excluya
 *     del proyecto paralelo y se ejecute secuencialmente.
 */
export const pgliteTestFiles = [
  // Portal de mandantes: alcance de cada uno, cuentas externas sin acceso interno e informes.
  "lib/__tests__/client-portal-pglite.test.ts",
  "db/schema-consistency.test.ts",
  // MIPER F1: columnas generadas P×C, estados y versiones inmutables.
  "db/__tests__/miper-constraints.test.ts",
  // MIPER F1: diccionarios por faena y prellenado del encabezado RE-04.
  "lib/__tests__/miper-dictionaries-prefill.test.ts",
  // MIPER F1: catálogo transversal de factores de riesgo (alta, baja lógica y uso).
  "lib/__tests__/miper-risk-factors.test.ts",
  // MIPER F1: crear MIPER por faena y período, encabezado y descarte de borrador.
  "lib/__tests__/miper-matrices.test.ts",
  // MIPER F1: filas y medidas con concurrencia optimista, inserción y borrado.
  "lib/__tests__/miper-entries.test.ts",
  // MIPER Fase D: acciones masivas atómicas (versión vieja, alcance, legacy, tope, D5 e historial).
  "lib/__tests__/miper-bulk.test.ts",
  // MIPER F1: foto viva del documento con nombres de diccionario y medidas.
  "lib/__tests__/miper-snapshot-service.test.ts",
  // MIPER Fase B: fotos en lote y prueba dorada de que la foto de una sola no cambió (snapshotSha).
  "lib/__tests__/miper-snapshot-batch.test.ts",
  // MIPER F1: flujo completo (envío, observaciones, aprobación técnica y Legal y RRHH).
  "lib/__tests__/miper-workflow.test.ts",
  // MIPER F3 (§9.1): alertas del flujo (fila Intolerable, pasos de revisión) y
  // barrido diario de ocurrencias, emitidas post-commit y deduplicadas.
  "lib/__tests__/miper-notifications.test.ts",
  // MIPER F1: espacio de trabajo, bandeja por rol, lista e historial.
  "lib/__tests__/miper-queries.test.ts",
  // MIPER Fase B: portada por faena (alcance, faenas sin MIPER, «requiere mi acción», «sin control»).
  "lib/__tests__/miper-portfolio.test.ts",
  // MIPER F3: importación del RE-04 (vista previa por fila, carga a borrador y
  // agregado al vigente, aviso de fila Intolerable después del COMMIT).
  "lib/__tests__/miper-import.test.ts",
  // MIPER F2: programa de trabajo (vínculo único, ocurrencias y registros
  // de sólo inserción).
  "db/__tests__/miper-program-constraints.test.ts",
  // MIPER F2: consulta del Programa de Trabajo (encabezado RE-04.1, actividades,
  // ocurrencias con resultado vigente y avance derivado).
  "lib/__tests__/miper-program-queries.test.ts",
  // MIPER F2: servicio del programa (encabezado, actividades y vínculos),
  // generación desde las medidas y ejecución de las ocurrencias.
  "lib/__tests__/miper-program.test.ts",
  "lib/__tests__/miper-program-generation.test.ts",
  "lib/__tests__/miper-program-occurrences.test.ts",
  "lib/__tests__/miper-program-execution.test.ts",
  "db/__tests__/operational-integrity-constraints.test.ts",
  "db/__tests__/pdtp-worksite-cascade.test.ts",
  "db/__tests__/pdtp-check-constraints.test.ts",
  "db/__tests__/pdtp-catalog-activity-constraints.test.ts",
  "db/__tests__/purchase-credit-note-constraints.test.ts",
  // COM-002: el CHECK que impide declarar un medidor reemplazado sin motivo.
  "db/__tests__/fuel-load-meter-replacement-constraints.test.ts",
  // Talleres propios (0432): tipo y faena del taller, y FK compuestas desde la OT y la correctiva.
  "db/__tests__/mant-workshops-kind-constraints.test.ts",
  "db/__tests__/container-subject-constraints.test.ts",
  "lib/services/billing/__tests__/sync-integration.test.ts",
  "lib/services/billing/__tests__/queries-scope.test.ts",
  "lib/services/billing/__tests__/payments-integration.test.ts",
  "lib/services/billing/__tests__/duplicates-integration.test.ts",
  "lib/__tests__/admin-user-scope.test.ts",
  "lib/__tests__/admin-roles-service.test.ts",
  "lib/services/pdtp/admin-catalogs.test.ts",
  "lib/__tests__/bootstrap.test.ts",
  "lib/__tests__/cancel-request-service.test.ts",
  "lib/__tests__/create-submitted-request-service.test.ts",
  "lib/__tests__/invoice-reconciliation-service.test.ts",
  "lib/__tests__/invoice-line-auto-link.test.ts",
  "lib/__tests__/invoice-line-allocations-service.test.ts",
  "lib/__tests__/operational-integrity-ledger.test.ts",
  "lib/__tests__/pago-manual-idempotente.test.ts",
  "lib/__tests__/analytics-chile-day.test.ts",
  // C-9 / C-10: gasto en combustible desde el libro del proveedor (regla canónica
  // compartida con la conciliación) y tendencia mensual de 12 meses.
  "lib/__tests__/analytics-fuel-provider.test.ts",
  // CHART-033: /analitica y Finanzas del tablero dan la misma cifra de gasto en OC (base de fecha única) y respetan la faena.
  "lib/__tests__/analytics-finance-parity.test.ts",
  // CHART-029: plazos del ciclo de abastecimiento (hitos, sólo cerrados, anuladas) y alcance por faena.
  "lib/__tests__/analytics-lead-time.test.ts",
  // P-8: el conteo de recepciones del tablero no incluye las anuladas y coincide con /reportes («Recepciones registradas»).
  "lib/__tests__/dashboard-receipts-voided-parity.test.ts",
  "lib/__tests__/dashboard-fuel-provider.test.ts",
  // CO-050: ledger durable de rechazos de la importación TCT, leído por hash del archivo.
  "lib/__tests__/consumption-import-rejections-pglite.test.ts",
  // CO-062: cursor durable por vehículo y señal de truncamiento del motor batch.
  "lib/__tests__/anomaly-batch-cursor-pglite.test.ts",
  // CO-045: el KPI de vencimientos del Tablero cuenta equipos activos con el criterio de Flota
  // (columna declarada + documento vigente), no filas de `fleet_vehicle_documents`.
  "lib/__tests__/dashboard-fleet-snapshot-pglite.test.ts",
  "lib/__tests__/fleet-fuel-provider.test.ts",
  // C-9 (lecturas de medidor de Flota): recorrido y última lectura desde `fuel_meter_readings`.
  "lib/__tests__/fleet-meter-readings.test.ts",
  "lib/__tests__/operational-integrity-watermark.test.ts",
  "scripts/verify-purchase-invoice-allocations.test.ts",
  // Los fixtures de `npm run ss` contra las migraciones reales: sin esto, una
  // migración podía invalidarlos y el repo no lo sabía hasta correr la
  // auditoría completa (caso 0281 / TIA-001, 2026-09-15).
  "scripts/capture-fixtures-pglite.test.ts",
  "lib/__tests__/preflight-invoice-reconciliation.test.ts",
  "lib/__tests__/epp-stock-availability.test.ts",
  "lib/__tests__/deliveries-size-stock-pglite.test.ts",
  "lib/__tests__/epp-delivery-scale-reconciliation.test.ts",
  // BOD (auditoría 2026-10-05): EPP recibido y aún por entregar, compartido por
  // /entregas y el aviso de /bodega.
  "lib/__tests__/epp-pending-delivery.test.ts",
  "lib/__tests__/epp-import-family-type.test.ts",
  "lib/__tests__/epp-import-size-family.test.ts",
  "lib/__tests__/epp-clothing-sizes.test.ts",
  // EPP con logo: todo camino que escribe product_attributes aplica applyLogoRule.
  "lib/__tests__/epp-logo-backfill.test.ts",
  "lib/__tests__/epp-logo-catalog-writes.test.ts",
  "lib/__tests__/epp-size-ranges.test.ts",
  "lib/__tests__/size-catalog-sync.test.ts",
  "lib/__tests__/epp-sizes-constraints.test.ts",
  "lib/__tests__/epp-duplicate-size-reconciliation.test.ts",
  "lib/__tests__/request-status-reconciliation.test.ts",
  "lib/__tests__/admin-product-attributes-persistence.test.ts",
  "lib/__tests__/admin-product-add-sizes.test.ts",
  "lib/__tests__/epp-family-form.test.ts",
  "lib/__tests__/product-units-catalog.test.ts",
  // CAT-003: la FK de unidad y el rechazo por fila del importador masivo.
  "lib/__tests__/cat-003-unidad-producto-catalogo.test.ts",
  "lib/__tests__/operational-work-queue-quotation-source.test.ts",
  // OC-2026-0065: con guía viva, la recepción en faena de la cola lleva a la guía.
  "lib/__tests__/operational-work-queue-guide-source.test.ts",
  // F41: cola, insignia y botones de recepción cuentan la misma OC (`orderAwaits*`).
  "lib/__tests__/order-awaits-parity-pglite.test.ts",
  // E2E-004: la cola operacional también vigila el pago de la factura.
  "lib/__tests__/e2e-004-cola-vigila-el-pago.test.ts",
  // PEND-003: la CTA de seguimiento SST abre su propia evaluación.
  "lib/__tests__/pend-003-cta-seguimiento-sst.test.ts",
  "lib/__tests__/operational-work-queue-capa-duplicada.test.ts",
  "lib/__tests__/operational-work-queue-row-identity.test.ts",
  "lib/__tests__/operational-work-queue-mias-pglite.test.ts",
  // PV-3 (F1): los pasos pendientes del RE-20 en Mis pendientes, una fila por paso y por permiso.
  // F106: quién es «sólo del comité» (rol cphs cuyo investigate no le llega por otro rol ni permiso directo): la regla de la cola, el aviso y la ficha.
  "lib/__tests__/incident-committee-only-pglite.test.ts",
  "lib/__tests__/operational-work-queue-incidentes-pglite.test.ts",
  // IC-4 (F70): la fila de CAPA dice el verbo del estado y sólo llega a quien puede darlo.
  "lib/__tests__/operational-work-queue-capa-por-estado-pglite.test.ts",
  // MIPER F3 (§9.1): el tipo MIPER en la cola «Mi trabajo» —ocurrencias vencidas
  // y matrices esperando firma— y en la atención de Prevención.
  "lib/__tests__/miper-work-queue.test.ts",
  "lib/__tests__/combustibles-scope.test.ts",
  "lib/__tests__/ti-dashboard-assets-by-age.test.ts",
  // TI L7: «Atención hoy» del Resumen y hojas de reportes (forma de filas y alcance de faena).
  "lib/__tests__/ti-attention-and-reports.test.ts",
  "lib/__tests__/compras-export-invoice-filter.test.ts",
  // Faltaba desde que se escribió: instancia PGlite y migra, así que corriendo
  // en el proyecto paralelo competía por CPU con los demás.
  "lib/__tests__/compras-inbox-scope.test.ts",
  // Faltaban desde que se escribieron: instancian PGlite y migran, así que
  // corriendo en el proyecto paralelo competían por CPU con los demás.
  "lib/__tests__/operational-work-queue-pdtp-activity-source.test.ts",
  "lib/__tests__/pdtp-accreditation.test.ts",
  "lib/__tests__/pdtp-program-acknowledgments.test.ts",
  "lib/__tests__/pdtp-annual-minimum.test.ts",
  "lib/__tests__/pdtp-document-accreditation.test.ts",
  // Documentos generados → Cloudreve: la cola de archivado (2026-09-24).
  "lib/__tests__/generated-documents-archive.test.ts",
  "lib/__tests__/pdtp-catalog-activities.test.ts",
  "lib/__tests__/pdtp-accreditation-bindings.test.ts",
  // Vínculos operativos actividad ↔ instrumento: servicio, estado por faena, lote, permisos, copia (plan de vinculación bidireccional).
  "lib/__tests__/pdtp-instrument-links.test.ts",
  // Motor de acreditación con vínculos operativos, regla de sujetos y evento propio.
  "lib/__tests__/pdtp-instrument-link-accreditation.test.ts",
  // Reconciliación de un vínculo con los hechos anteriores (libro y proveedores nativos).
  "lib/__tests__/pdtp-link-reconciliation.test.ts",
  // Capacitación → PDTP: cursos de usuario, cobertura por personas distintas (caso 6 y 7), «Ver cálculo» y su paridad con el indicador.
  "lib/__tests__/pdtp-training-coverage.test.ts",
  "lib/__tests__/prevention-training-occurrences-migration.test.ts",
  "lib/__tests__/prevention-training-occurrences-pglite.test.ts",
  "lib/__tests__/prevention-program-slots-pglite.test.ts",
  // CHART-008: lectores del calendario de cumplimiento faena × mes (alcance, paridad con la lista, activación por faena).
  "lib/__tests__/prevention-compliance-calendar-pglite.test.ts",
  "lib/__tests__/prevention-training-occurrences-page-pglite.test.ts",
  "lib/__tests__/worksite-deactivation-pdtp.test.ts",
  "lib/__tests__/code-sequences.test.ts",
  "lib/__tests__/dispatch-guides.test.ts",
  "lib/__tests__/gdi-002-entrega-stock-en-transito.test.ts",
  "lib/__tests__/e2e-001-recorte-saldo-avisa-solicitante.test.ts",
  // APR-002: la aprobación masiva avisa al solicitante igual que la individual.
  "lib/__tests__/apr-002-aprobacion-masiva-avisa-solicitante.test.ts",
  "lib/__tests__/document-chain.test.ts",
  "lib/__tests__/feedback.test.ts",
  "lib/__tests__/feedback-sla-reminders.test.ts",
  "lib/__tests__/accountable-fuel-loads.test.ts",
  "lib/__tests__/fleet-document-versioning.test.ts",
  "lib/__tests__/fuel-cycle-integration.test.ts",
  "lib/__tests__/copec-sync-state-pglite.test.ts",
  "lib/__tests__/fuel-provider-supplier-catalog.test.ts",
  "lib/__tests__/fuel-provider-reconciliation.test.ts",
  "lib/__tests__/fuel-load-lifecycle.test.ts",
  "lib/__tests__/fuel-cycle-invariants.test.ts",
  "lib/__tests__/fuel-load-anomaly-reevaluation.test.ts",
  // Control de combustible: proyección a la serie canónica, revisión de cargas
  // marcadas y consultas agregadas de las vistas G/R, C y V.
  "lib/__tests__/fuel-control-projection.test.ts",
  "lib/__tests__/fuel-control-review.test.ts",
  "lib/combustibles/__tests__/meter-readings-identity.test.ts",
  "lib/combustibles/__tests__/preflight-fuel-integrations-pglite.test.ts",
  "lib/combustibles/__tests__/provider-pending-items-pglite.test.ts",
  "lib/combustibles/control/queries/queries.test.ts",
  "lib/combustibles/control/queries/seals.test.ts",
  "lib/combustibles/control/queries/reconciliation.test.ts",
  "lib/combustibles/control/queries/idle.test.ts",
  // Formulario de terreno: el medio sugerido por el lugar de carga sobrevive al renombre de pantalla del medio.
  "lib/services/fuel-tae/field-config.test.ts",
  "lib/__tests__/fuel-control-imports-pglite.test.ts",
  // VisionLink: cruce por serie, upsert idempotente y fuente separada de los lotes manuales.
  "lib/__tests__/visionlink-sync-pglite.test.ts",
  // Wialon: posiciones y medidores con fuente propia, upsert idempotente y unidades sin vincular.
  "lib/__tests__/wialon-sync-pglite.test.ts",
  // Acciones de vínculo Wialon: alcance de faena al reasociar o desvincular.
  "app/(app)/flota/monitoreo/actions-wialon-links-pglite.test.ts",
  "lib/__tests__/fuel-control-catalogs-pglite.test.ts",
  "lib/__tests__/fuel-control-review-queue.test.ts",
  "lib/__tests__/fuel-log-personal.test.ts",
  // Combustible, tercera pasada: los casos abiertos que lista la ficha de una carga.
  "lib/__tests__/fuel-log-detail-cases-pglite.test.ts",
  // Rediseño de Combustible (2026-10-31): una suite por línea que toca base.
  "lib/__tests__/fuel-panel-pglite.test.ts",
  "lib/__tests__/fuel-review-marks-request-pglite.test.ts",
  "lib/__tests__/fuel-past-load-pglite.test.ts",
  "lib/__tests__/fuel-inbox-pglite.test.ts",
  // «Por revisar» › casos (CHART-023): casos por semana y gravedad en hora de Chile, pendientes por regla y filtro `?regla=`.
  "lib/__tests__/fuel-inbox-case-charts-pglite.test.ts",
  // Estanques (CHART-020, P-5): entradas y salidas por día civil chileno, curva que cierra en el «Nivel» de la tabla y alcance por faena.
  "lib/__tests__/fuel-storage-level-series-pglite.test.ts",
  // «Por revisar» › casos por semana (CHART-023, P-6): cuándo se creó o se modificó una regla (created_at, bitácora y updated_at), en hora de Chile.
  "lib/__tests__/fuel-anomaly-rule-changes-pglite.test.ts",
  "lib/__tests__/fuel-review-reopen-pglite.test.ts",
  "lib/__tests__/equipment-file-pglite.test.ts",
  // Panel operacional: agregado batch de combustible por activo (litros,
  // rendimiento, casos y costo facturado) con alcance y permisos.
  "lib/__tests__/operational-control-fuel-pglite.test.ts",
  // Panel operacional: inspecciones → hallazgos → CAPA vencidas por activo,
  // con runs canceladas y gating por prevention:capa:view.
  "lib/__tests__/operational-control-inspections-pglite.test.ts",
  // Panel operacional: disponibilidad sin inactivos, cobertura de estado y
  // desajuste ficha ↔ intervalo abierto.
  "lib/__tests__/operational-control-state-pglite.test.ts",
  // Panel operacional: vencimientos documentales con la columna canónica y
  // última telemetría GPS por vehículo.
  "lib/__tests__/operational-control-documents-gps-pglite.test.ts",
  // Cruce OnWay + Wialon por vehículo en el panel y en Monitoreo GPS.
  "lib/__tests__/operational-control-wialon-cross-pglite.test.ts",
  "lib/__tests__/fuel-statements-preview-pglite.test.ts",
  "lib/__tests__/fuel-sources-status-pglite.test.ts",
  "lib/__tests__/copec-medio-tct-pglite.test.ts",
  // Faltaba desde que se escribió: instancia PGlite y migra, igual que las de
  // arriba con el mismo comentario.
  "lib/__tests__/anomaly-detection-integration.test.ts",
  // Partes del mismo motor, separadas para que ningún archivo pase de 500 líneas.
  "lib/__tests__/anomaly-detection-batch-integration.test.ts",
  "lib/__tests__/anomaly-detection-evidence-integration.test.ts",
  "lib/__tests__/full-flow-integration.test.ts",
  "lib/__tests__/integration-rbac-sequences.test.ts",
  "lib/__tests__/item-state-mutations.test.ts",
  "lib/__tests__/module-toggles.test.ts",
  "lib/__tests__/tae-import-ledger-scope.test.ts",
  "lib/__tests__/notification-permission-targeting.test.ts",
  // B-AV: app conectada, dueños de la faena y permisos múltiples para los avisos de traspaso.
  "lib/__tests__/notification-channels-pglite.test.ts",
  "lib/__tests__/notification-service.test.ts",
  "lib/__tests__/operational-assignments.test.ts",
  "lib/__tests__/pending-purchase-queue.test.ts",
  // Borrado de solicitudes aprobadas con OC en borrador (SOL-0073, 2026-11-30).
  "lib/__tests__/requests-delete-approved-pglite.test.ts",
  "lib/__tests__/pdtp-coverage-r2.test.ts",
  "lib/__tests__/pdtp-compliance-zero.test.ts",
  // I12 (T7b): cifras doradas y presupuesto de consultas del cumplimiento PDTP.
  "lib/__tests__/pdtp-compliance-performance.test.ts",
  // Tarea 3.2: desvíos por celda aplicados en la costura única
  // (loadProgramScheduleAndExecutions) — indicador, RE-36, exclusión mutua
  // con ejecuciones y no-alteración de la huella firmada.
  "lib/__tests__/pdtp-deviations.test.ts",
  // M0.3: el «no aplica»/«no hecha» de las casillas llega al PDTP como desvío.
  "lib/__tests__/pdtp-slot-deviation-propagation.test.ts",
  // Fase 5: asignación nominal de actividades a personas, por faena.
  "lib/__tests__/pdtp-assignees.test.ts",
  // Fase 4: el cierre mensual por faena y su distribución por correo.
  "lib/__tests__/pdtp-period-closures.test.ts",
  "lib/__tests__/pdtp-closure-distribution.test.ts",
  "lib/__tests__/pdtp-re36-document.test.ts",
  // Actividades con fecha o frecuencia propia en la planilla y los dos Excel.
  "lib/__tests__/pdtp-own-date-sheet.test.ts",
  "lib/__tests__/pdtp-capability-subjects.test.ts",
  "lib/__tests__/pdtp-action-plan.test.ts",
  "lib/__tests__/pdtp-fulfillment.test.ts",
  "lib/__tests__/pdtp-lifecycle-instrument-gate.test.ts",
  // Configuración de actividad: cómo se acredita y cómo se mide (instrumento, evento, constancia; cobertura por personas).
  "lib/__tests__/pdtp-activity-accreditation-config.test.ts",
  // Alta sólo con título (código generado), corrección de texto en borrador y aviso de actividades sin fechas.
  "lib/__tests__/pdtp-activity-creation-texto.test.ts",
  "lib/__tests__/pdtp-approval-notices-pglite.test.ts",
  // Red de caracterización del rediseño "bandeja de habilitación": afirma el
  // conjunto exacto de (n, status) que emite la compuerta, que es lo que el
  // índice unificado de instrumentos no puede mover.
  "lib/__tests__/pdtp-coverage-instrument-identity.test.ts",
  "lib/__tests__/pdtp-constancias.test.ts",
  "lib/__tests__/prevention-alcotest.test.ts",
  "lib/__tests__/prevention-cgrd.test.ts",
  "lib/__tests__/pdtp-coverage-sources.test.ts",
  "lib/__tests__/pdtp-evidence-gc.test.ts",
  // PREV-M04/M09 (T7a): RESTRICT en ejecuciones, desvíos y cierres + guardas D26.
  "lib/__tests__/pdtp-delete-restrict.test.ts",
  // Auditoría 2026-09-26: evidencia obligatoria, envíos ajenos y asignación nominal.
  "lib/__tests__/pdtp-execution-integrity.test.ts",
  // Aprobar varias semanas de una faena y avisar el rechazo a quien registró.
  "lib/__tests__/pdtp-approval-batch-and-rejection.test.ts",
  // Auditoría de production readiness 2026-09-28: prueba de realidad de 10
  // actividades más PRV-01/02/03 (evidencia verificada, segregación, futuro).
  "lib/__tests__/pdtp-production-readiness.test.ts",
  // PRV-05/PRV-12: cancelar obligaciones y anular aprobaciones pasan por revisión.
  "lib/__tests__/pdtp-review-requests.test.ts",
  // PRV-14: vigilancia de crons de Prevención detenidos.
  "lib/__tests__/cron-staleness.test.ts",
  // PRV-13: bitácora de sólo agregar (trigger 0340).
  "lib/__tests__/pdtp-audit-append-only.test.ts",
  // PREV-I03 (resto): registra lo propio —asignado o responsable por cargo— salvo Prevención.
  "lib/__tests__/pdtp-registration-authority.test.ts",
  // PREV-M09: obligaciones paginadas y filtradas en la base.
  "lib/__tests__/pdtp-obligations-pagination.test.ts",
  // C05-A: la revisión v+1 copia todo el contenido de la actividad.
  "lib/__tests__/pdtp-revision-midyear.test.ts",
  // T6 (PREV-C05-B/C/D): ventanas por versión, consolidación anual y traspaso.
  "lib/__tests__/pdtp-revision-windows.test.ts",
  // T5 (cambio de año 2027): transición, cierre anual y copia al año siguiente.
  "lib/__tests__/pdtp-year-transition.test.ts",
  "lib/__tests__/pdtp-year-close.test.ts",
  "lib/__tests__/pdtp-year-copy.test.ts",
  // DEPLOY-0329: el SQL del chequeo de años con dos programas activos.
  "lib/__tests__/migration-preflight-pdtp-active.test.ts",
  "lib/__tests__/risk-map-gc.test.ts",
  "lib/__tests__/risk-map-miper-version-pglite.test.ts",
  "lib/__tests__/pdtp-reminders-dedup.test.ts",
  "lib/__tests__/pdtp-revision-diff-decisions.test.ts",
  "lib/__tests__/pdtp-revocations.test.ts",
  "lib/__tests__/pdtp-objectives.test.ts",
  "scripts/__tests__/apply-pdtp-2026-objectives.test.ts",
  "scripts/__tests__/apply-pdtp-2026-mechanisms.test.ts",
  "lib/__tests__/pdtp-worksites.test.ts",
  "lib/__tests__/pdtp-schedule-presets-batch.test.ts",
  "lib/__tests__/physical-inventory-service.test.ts",
  "lib/__tests__/prevention-pdtp.test.ts",
  "lib/__tests__/prevention-capa-list.test.ts",
  "lib/__tests__/prevention-capa-manual-y-exencion.test.ts",
  "lib/__tests__/prevention-incident-public-reports.test.ts",
  "lib/__tests__/prevention-incidents-workflow-gaps.test.ts",
  "lib/__tests__/permission-holders.test.ts",
  "lib/__tests__/prevention-signatures-pglite.test.ts",
  "lib/__tests__/prevention-cphs-deliveries-pglite.test.ts",
  "lib/__tests__/prevention-t3-contracts-pglite.test.ts",
  "lib/__tests__/prevention-lifting-pglite.test.ts",
  "lib/__tests__/prevention-folios-pglite.test.ts",
  "lib/__tests__/prevention-line-b-pglite.test.ts",
  "lib/__tests__/prevention-cierre-f-pglite.test.ts",
  "lib/__tests__/pdtp-cierre-linea-e.test.ts",
  "lib/__tests__/prevention-cphs-governance-pglite.test.ts",
  "lib/__tests__/prevention-cphs-meeting-notice-pglite.test.ts",
  "lib/__tests__/prevention-cphs-held-meeting-pglite.test.ts",
  "lib/__tests__/prevention-cphs-post-accident-pglite.test.ts",
  "lib/__tests__/operational-work-queue-cphs-pglite.test.ts",
  "lib/__tests__/operational-work-queue-casos-reservados-pglite.test.ts",
  "lib/__tests__/prevention-inspection-template-parity-notice-pglite.test.ts",
  "lib/__tests__/prevention-cphs-reminders-pglite.test.ts",
  "lib/__tests__/prevention-department-pglite.test.ts",
  "lib/__tests__/prevention-reserved-cases-pglite.test.ts",
  "lib/__tests__/prevention-epp-person-pglite.test.ts",
  "lib/__tests__/prevention-legal-folder-pglite.test.ts",
  "lib/__tests__/miper-diffusion-pglite.test.ts",
  "lib/__tests__/prevention-risk-information-pglite.test.ts",
  "lib/__tests__/prevention-substances-pglite.test.ts",
  "lib/__tests__/prevention-courses-pglite.test.ts",
  // Ficha de un curso de Capacitación (sesiones y asistentes por curso, alcance por faena, asistencias anuladas).
  "lib/__tests__/prevention-training-course-detail-pglite.test.ts",
  "lib/__tests__/miper-coverage-pglite.test.ts",
  "lib/__tests__/prevention-riohs-filings-pglite.test.ts",
  "lib/__tests__/pdtp-miper-coverage-pglite.test.ts",
  "lib/__tests__/prevention-incidents-avisos-inmediatos.test.ts",
  // Fase 0.7: las tarjetas de /prevencion/incidentes responden a los filtros de la lista.
  "lib/__tests__/prevention-incident-dashboard-counts.test.ts",
  "lib/__tests__/prevention-cphs-program-persistence.test.ts",
  "lib/__tests__/prevention-cphs-certification-persistence.test.ts",
  "lib/__tests__/backfill-cphs-mandatory-sessions.test.ts",
  "lib/__tests__/prevention-hygiene-pdtp-accreditation.test.ts",
  "lib/__tests__/prevention-heat-occupational-pglite.test.ts",
  "lib/__tests__/prevention-health-privacy-pglite.test.ts",
  "lib/__tests__/prevention-health-expiring-pglite.test.ts",
  // N°50: el saneamiento de las exenciones previas antes del CHECK de motivo.
  "lib/__tests__/prevention-surveillance-exempt-migration.test.ts",
  "lib/__tests__/pdtp-occurrence-gap-obligation.test.ts",
  "lib/__tests__/pdtp-indicators-reopen-revocation.test.ts",
  "lib/__tests__/prevention-emergency-plan-seed.test.ts",
  "lib/__tests__/prevention-imminent-risk-pglite.test.ts",
  "lib/__tests__/prevention-emergency-t3-pglite.test.ts",
  // PER-001 y E2E-005 de la auditoría 2026-09-14.
  "lib/__tests__/prevention-permit-crew-ack-blocker.test.ts",
  // FX-C: vencimiento, supervisor/peligro validados y avisos del permiso.
  "lib/__tests__/prevention-permit-workflow-gates-pglite.test.ts",
  // PT-2 + PV-7 y PV-8: la cola de permisos (aprobar, habilitar, reanudar) y sus avisos.
  "lib/__tests__/prevention-permits-handoff-queue-pglite.test.ts",
  "lib/__tests__/prevention-permit-tanda3-pglite.test.ts",
  // FX-C: un hallazgo cerrado no bloquea la revisión ni se deriva a CAPA.
  "lib/__tests__/prevention-inspection-closed-finding-gates-pglite.test.ts",
  "lib/__tests__/prevention-preuso-no-operar-pglite.test.ts",
  "lib/__tests__/prevention-acuse-sin-cuenta.test.ts",
  "lib/__tests__/prevention-risk-control-ineffective-capa.test.ts",
  "lib/__tests__/pdtp-preventive-organization-obligation.test.ts",
  "lib/__tests__/pdtp-worker-lifecycle-obligation.test.ts",
  "lib/__tests__/pdtp-worker-onboarding-accreditation.test.ts",
  "lib/__tests__/pdtp-worker-sensitivity-accreditation.test.ts",
  "lib/__tests__/pdtp-epp-delivery-accreditation.test.ts",
  "lib/__tests__/worksite-lifecycle.test.ts",
  "lib/__tests__/prevention-emergency-list.test.ts",
  "lib/__tests__/emergency-resource-inventory-pglite.test.ts",
  "lib/__tests__/prevention-containers-pglite.test.ts",
  "lib/__tests__/prevention-inspection-container-subject-pglite.test.ts",
  // Reporte de Equipos v03: programación diaria de lunes a sábado (el snapshot decide; v02 sigue igual).
  "lib/__tests__/prevention-inspection-scheduler-sundays-pglite.test.ts",
  // Reporte de Equipos v03: secciones por tipo de equipo, horómetro y firmas del papel por el servicio real.
  "lib/__tests__/prevention-inspection-vehicle-sections-pglite.test.ts",
  // Carga masiva del Reporte de Equipos en papel: subida, duplicados, registro y descarte.
  "lib/__tests__/prevention-paper-intake-pglite.test.ts",
  // Lectura en segundo plano de lo manuscrito del encabezado (cola, reintentos y propuesta).
  "lib/__tests__/prevention-paper-header-reads-pglite.test.ts",
  // Inspecciones, Ola 1: captura (códigos de error, filas idénticas, evidencia), bandeja (KPI y
  // total bajo filtros), exports Excel (fechas de Chile, etiquetas, Anexo 15) y catálogo
  // (versiones, fuente oficial, tipo por defecto, rollback).
  "lib/__tests__/prevention-inspection-capture-pglite.test.ts",
  "lib/__tests__/prevention-inspection-lists-pglite.test.ts",
  "lib/__tests__/prevention-inspections-export-pglite.test.ts",
  "lib/__tests__/prevention-inspection-catalog-pglite.test.ts",
  "lib/__tests__/prevention-inspection-risk-entries-pglite.test.ts",
  "lib/__tests__/prevention-inspection-overdue-programs-pglite.test.ts",
  "lib/__tests__/prevention-inspection-epp-rows-pglite.test.ts",
  "lib/__tests__/prevention-inspection-template-preview-pglite.test.ts",
  // Faltaba desde que se escribió (Grupo B): instancia PGlite y migra, así que
  // en el proyecto paralelo competía por CPU y corría con el timeout de 20 s,
  // no con los 60 s que necesita la instrumentación de `--coverage` del CI.
  "lib/__tests__/prevention-dia-civil-chileno.test.ts",
  "lib/__tests__/prevention-documents-persistence.test.ts",
  "lib/__tests__/prevention-ppa-workflow-persistence.test.ts",
  "lib/__tests__/purchasing-service.test.ts",
  "lib/__tests__/service-items-flow.test.ts",
  "lib/__tests__/receiving-two-stage.test.ts",
  "lib/__tests__/registro-action.test.ts",
  "lib/__tests__/requests-delete.test.ts",
  // Editar un ítem pendiente con el updatedAt que entrega la ficha (formato JSON de la consulta relacional).
  "lib/__tests__/request-item-edit-pglite.test.ts",
  "lib/__tests__/sst-alerts.test.ts",
  "lib/__tests__/sst-delete-evaluation.test.ts",
  "lib/__tests__/sst-worker-evaluations-scope.test.ts",
  "lib/__tests__/sst-integrity-constraints.test.ts",
  "lib/__tests__/stock-documents.test.ts",
  "lib/__tests__/stock-export.test.ts",
  "lib/__tests__/stock-availability-pglite.test.ts",
  "lib/__tests__/stock-service.test.ts",
  "lib/__tests__/worker-stock-delivery.test.ts",
  // SRE-2 (D37): entregar desde bodega cierra la solicitud de EPP u otro (cobertura total, anulación, avisos, integridad).
  "lib/__tests__/stock-cover-delivery-pglite.test.ts",
  // SRE-3 (F64/M23): qué solicitudes ofrece Entregas para cerrar con el stock (cobertura total, estados, tipo, alcance).
  "lib/__tests__/stock-cover-candidates-pglite.test.ts",
  // SRE-4/SRE-10 (M23, D40): el stock a la vista (cantidad agregada, sin bloqueo) y la acción del formulario de solicitudes.
  "lib/__tests__/stock-glance-pglite.test.ts",
  // SRE-4 (M23): «Pedir entrega a bodega» avisa a quienes entregan en la faena (deliveries_create), idempotente.
  "lib/__tests__/stock-delivery-request-notify-pglite.test.ts",
  // M23: «Pedir entrega a bodega» desde Aprobaciones y Compras (permiso, alcance de faena, destinatarios, idempotencia).
  "lib/__tests__/ask-warehouse-delivery-action-pglite.test.ts",
  "lib/__tests__/worker-position-backfill-pglite.test.ts",
  "lib/__tests__/worker-positions-service.test.ts",
  "lib/__tests__/worker-offboarding.test.ts",
  "lib/__tests__/password-reset.test.ts",
  // PRI-002: ejercita la supresión de un caso reservado contra PGlite migrado.
  "lib/__tests__/prevention-privacy-reserved-redaction.test.ts",
  // FX-A: permisos de dominio e idempotencia persistida al ejecutar derechos.
  "lib/__tests__/prevention-privacy-execution-authorization.test.ts",
  "lib/__tests__/admin-productos-identidad-y-baja.test.ts",
  "lib/__tests__/proveedores-actions.test.ts",
  "lib/__tests__/facturacion-clientes-identidad.test.ts",
  "lib/__tests__/cron-run-ledger.test.ts",
  // PREV-I13: alertas por correo del escaneo de integridad y de crons de Prevención fallidos.
  "lib/__tests__/prevention-ops-alerts.test.ts",
  "lib/__tests__/deadline-reminders.test.ts",
  // Licencias de conducir (2026-11): nómina por capacidad del cargo, alcance de faena, auditoría y carga idempotente.
  "lib/__tests__/driver-licenses-pglite.test.ts",
  "lib/reports/export-module/solicitudes.test.ts",
  "lib/__tests__/segregacion-dinero.test.ts",
  "lib/__tests__/inspection-finding-closure.test.ts",
  "lib/__tests__/supplier-document-crosscheck.test.ts",
  "lib/__tests__/diagnose-delivery-quantities.test.ts",
  "lib/__tests__/trabajadores-scope.test.ts",
  "lib/__tests__/trazabilidad-export-scope.test.ts",
  "lib/__tests__/trazabilidad-item.test.ts",
  "lib/__tests__/traceability-integrity-cases.test.ts",
  "lib/__tests__/sst-document-taxonomy-pglite.test.ts",
  // ── Módulo TI ─────────────────────────────────────────────────────────────
  "lib/__tests__/ti-assets-pglite.test.ts",
  "lib/__tests__/ti-asset-types-pglite.test.ts",
  "lib/__tests__/ti-assignments-pglite.test.ts",
  "lib/__tests__/ti-tickets-pglite.test.ts",
  "lib/__tests__/ti-licenses-access-pglite.test.ts",
  "lib/__tests__/ti-maintenance-retirement-pglite.test.ts",
  "lib/__tests__/ti-alerts-pglite.test.ts",
  "lib/__tests__/ti-attachments-pglite.test.ts",
  // ── PDTP (Prevención) ────────────────────────────────────────────────────
  "lib/services/pdtp-adapters/external-engagement-accreditation-connector.test.ts",
  // Suites que instanciaban PGlite sin estar registradas: corrían en el proyecto
  // paralelo y quedaban fuera de `npm run test:pglite` (PREV-M08). Las detecta
  // `tests/pglite-files.test.ts`.
  "lib/__tests__/prevention-campaigns.test.ts",
  "lib/__tests__/prevention-incidents-re20.test.ts",
  // El incidente copia el sexo del padrón al vincular al trabajador.
  "lib/__tests__/prevention-incidents-worker-sex.test.ts",
  "lib/__tests__/prevention-incidents-report-criteria.test.ts",
  "lib/__tests__/prevention-incident-handoff-notices-pglite.test.ts",
  // F16 (NP-8): `oc_sent` por oficina o faena sin quien emite, «ya se compró» y «va en camino» a quien pidió y al autor de la nota.
  "lib/__tests__/oc-emitida-avisos-pglite.test.ts",
  // A7 (NP-9): cancelar la solicitud de una nota con motivo y aviso; una solicitud común no se cancela por esa vía.
  "lib/__tests__/np-cancelar-solicitud-pglite.test.ts",
  // A7 (NP-10): «No se consigue» rechaza el ítem y la línea de la nota con el motivo; jefatura la reabre; avisos y guardas.
  "lib/__tests__/np-no-se-consigue-pglite.test.ts",
  // F3: los avisos de la compra y de la llegada al autor de la nota abren en la app del mecánico si la tiene conectada.
  "lib/__tests__/np-avisos-autor-app-pglite.test.ts",
  // AR-4/AR-3: la CAPA del incidente exige responsable que pueda cumplirla; el de la DIAT, quien abre lo reservado.
  "lib/__tests__/prevention-incidents-capa-responsible-pglite.test.ts",
  // IR-5/IR-7/IR-6: qué falta para cerrar, quién puede cerrar (D18) y la difusión y el seguimiento después del cierre (D17).
  "lib/__tests__/prevention-incidents-closure-pglite.test.ts",
  "lib/__tests__/prevention-incidents-verify-notice-pglite.test.ts",
  // IR-7: el script de una vez que corrige «quién completó la investigación» en casos abiertos (no adivina).
  "scripts/__tests__/fix-incident-investigation-completer-pglite.test.ts",
  // 0349: el catálogo pasa a hombre / mujer / otro y convierte los datos previos.
  "lib/__tests__/worker-sex-catalog-migration.test.ts",
  "lib/__tests__/fuel-log-integration.test.ts",
  "lib/__tests__/fuel-tae-security-integration.test.ts",
  "lib/combustibles/__tests__/copec-coverage-store.test.ts",
  "lib/combustibles/__tests__/provider-mappings.test.ts",
  "lib/__tests__/contract-assignments-schema-pglite.test.ts",
  "lib/__tests__/contracts-operational-pglite.test.ts",
  "lib/__tests__/contract-costs-pglite.test.ts",
  "lib/__tests__/contract-assignments-pglite.test.ts",
  "lib/__tests__/fleet-relocation-pglite.test.ts",
  "lib/combustibles/__tests__/tae-receipts-card.test.ts",
  "lib/__tests__/inspection-capa-lifecycle-pglite.test.ts",
  "lib/__tests__/retired-mantenciones-pglite.test.ts",
  "lib/__tests__/report-export-solicitudes-scope.test.ts",
  "lib/__tests__/substitutions.test.ts",
  // T4 (evidencia e historial): bitácora de envíos, sha256 y segregación.
  "lib/__tests__/pdtp-execution-history.test.ts",
  "lib/__tests__/pdtp-evidence-link-ownership.test.ts",
  "lib/__tests__/prevention-capa-evidence-file.test.ts",
  "lib/__tests__/prevention-capa-segregacion-cierre-pglite.test.ts",
  "lib/__tests__/prevention-capa-responsable-sugerido-pglite.test.ts",
  "lib/__tests__/prevention-ppa-handoff-queue-pglite.test.ts",
  "lib/__tests__/prevention-ppa-handoff-notices-pglite.test.ts",
  "lib/__tests__/pdtp-evidence-references.test.ts",
  "lib/__tests__/pdtp-scheduled-start.test.ts",
  // T3 (fuentes: instancias e integración).
  "lib/__tests__/pdtp-scheduled-instance-integrity.test.ts",
  // C07 sobre ocurrencias: "no aplica" y cancelación en revisión.
  "lib/__tests__/pdtp-scheduled-instance-outcome-review.test.ts",
  "scripts/__tests__/revert-pdtp-revoked-approvals.test.ts",
  "scripts/__tests__/retire-aramco-pglite.test.ts",
  // Decisiones de catálogo EPP 2026-10-29: atributos faltantes, nombre del Evalight y color Piedra.
  "scripts/__tests__/apply-epp-catalog-decisions-2026-10-29.test.ts",
  "scripts/__tests__/apply-fleet-copec-decisions-2026-10-29.test.ts",
  "scripts/__tests__/apply-vencimientos-planilla-2026-11.test.ts",
  "scripts/__tests__/apply-lista-empleados-2026-11.test.ts",
  "lib/__tests__/talana-sync-pglite.test.ts",
  // Lecturas de /admin/talana y de la ficha del trabajador (resumen, diferencias, fusible auditado).
  "lib/__tests__/talana-read-pglite.test.ts",
  // Ajustes de integraciones cifrados en system_settings: lectura, respaldo del .env y rotación del llavero.
  "lib/__tests__/encrypted-settings-pglite.test.ts",
  "scripts/__tests__/apply-mantencion-correcciones-2026-10-31.test.ts",
  "scripts/__tests__/apply-copec-dated-mappings-2026-10-30.test.ts",
  // Mantención de equipos: carga inicial idempotente y conciliada con la flota (§13).
  "lib/__tests__/mantencion-seed-pglite.test.ts",
  // Mantención de equipos: recepción de registros, folio, revalidación y ciclo de vida (L1a).
  "lib/__tests__/mantencion-sync-pglite.test.ts",
  "lib/__tests__/mantencion-sync-http-pglite.test.ts",
  "lib/__tests__/mantencion-sync-catalog-pglite.test.ts",
  // Historial de la flota para la app: tope por equipo, privacidad, versión (ETag) y la foto con Bearer.
  "lib/__tests__/mantencion-app-history-pglite.test.ts",
  "lib/__tests__/mantencion-history-pglite.test.ts",
  // «Exportar Excel» del Historial: alcance, filas iguales a la lista, filtros, celdas, bitácora, metadatos y tope.
  "lib/__tests__/mantencion-history-export-pglite.test.ts",
  // La unidad (km/h) es del equipo, no del tipo: camiones de producción en horas y los de Biodiversa en km (2026-11-25).
  "lib/__tests__/mantencion-unidad-por-equipo-fleet-pglite.test.ts",
  // Órdenes de trabajo (2026-11): alta, transiciones por rol, concurrencia, rechazo, CAPA y avisos; y la sincronización del teléfono.
  // MEC-OT-REQ: «Avisar a mi jefatura»: pedir una OT desde la app (idempotente por el id del teléfono), el aviso y el catálogo.
  "lib/__tests__/mantencion-solicitudes-pglite.test.ts",
  // MEC-REJ-1: lo que la sincronización rechaza queda en la plataforma (`mant_sync_rejections`), con aviso a la jefatura y al mecánico.
  "lib/__tests__/mantencion-sync-rechazos-pglite.test.ts",
  "lib/__tests__/mantencion-work-orders-pglite.test.ts",
  // Asignar varias OT de una vez desde la lista: permiso, alcance, fallo parcial y tope (2026-12-01).
  "lib/__tests__/mantencion-work-orders-asignacion-lote-pglite.test.ts",
  "lib/__tests__/mantencion-work-orders-sync-pglite.test.ts",
  "lib/__tests__/mantencion-work-orders-web-record-pglite.test.ts",
  "lib/__tests__/mantencion-work-orders-metrics-pglite.test.ts",
  // Mantención de equipos: alta, incorporación, patente, faena nueva, baja e importación (L4).
  "lib/__tests__/mantencion-equipment-pglite.test.ts",
  // «Crear OT / Ver OT-…» en la lista de Equipos: la OT abierta por equipo, con el alcance de la lista de OT (2026-12-01).
  "lib/__tests__/mantencion-equipment-open-ot-pglite.test.ts",
  // Mantención de equipos: administración de los cinco catálogos (alta, reactivación, renombre, baja, auditoría, ETag).
  "lib/__tests__/mantencion-catalog-admin-pglite.test.ts",
  // Mantención de equipos: edición de pautas con versión y snapshot, copia, asignación y baja (L4).
  "lib/__tests__/mantencion-schedules-pglite.test.ts",
  "lib/__tests__/mantencion-caracteristicas-pglite.test.ts",
  // Matrices de mantención 2026-12: carga de las 10 pautas, unidades, asignación por tipo, características, re-anclaje, retiro, simulación e idempotencia.
  "lib/__tests__/mantencion-matrices-apply-pglite.test.ts",
  // Actualización a las pautas consolidadas 2026-12: simulación, aplicación (E1, E2, N5), idempotencia, validación, bloqueo y reversión.
  "lib/__tests__/mantencion-consolidada-pglite.test.ts",
  // Pautas consolidadas 2026-12 con registros firmados y OT abiertas: lo firmado no cambia; próxima mantención y ciclo intactos.
  "lib/__tests__/mantencion-consolidada-registros-pglite.test.ts",
  // Mantención de equipos: lista de registros por alcance, filtros, indicadores, panel, Excel y PDF archivado (L3).
  "lib/__tests__/mantencion-records-pglite.test.ts",
  // Pautas preventivas de los formularios externos (2026-11-26): seed, idempotencia y ciclo de hitos.
  "lib/__tests__/mantencion-pautas-preventivas-pglite.test.ts",
  // «Marcar como revisados» en lote de Registros firmados: alcance, anulados, ya revisados, tope y bitácora.
  "lib/__tests__/mantencion-records-review-batch-pglite.test.ts",
  // Mantención de equipos: hoja de vida de la ficha (alcance, anuladas, totales), seguro y Excel del historial.
  "lib/__tests__/mantencion-equipment-life-pglite.test.ts",
  "lib/__tests__/mantencion-historical-import-pglite.test.ts",
  // Corrección del módulo de mantención (auditoría 2026-11-04). Las cuatro van
  // registradas aquí a propósito: el registro es del carril E, así que ningún
  // otro carril edita este archivo. (Carril A) suplantación del ejecutor,
  // alcance de escritura del taller y permisos de lectura del canal móvil.
  "lib/__tests__/mantencion-seguridad-pglite.test.ts",
  "lib/__tests__/padron-identidad-mantencion-pglite.test.ts",
  // (Carril B) composición de fotos, anulación de registros con OT, folio único
  // e idempotencia de `client_op_id`.
  "lib/__tests__/mantencion-integridad-pglite.test.ts",
  // (Carril D) `stale` de una OT en taller, salida de taller determinista, medidor del tipo y
  // pautas (el Panel viejo y su `loadPanel` se retiraron; ver el encabezado del archivo).
  "lib/__tests__/mantencion-taller-y-pautas-pglite.test.ts",
  // Estimación de mantención con lectura GPS o VisionLink más nueva que la oficial (y regresión de `!isActive`).
  "lib/__tests__/mantencion-gps-estimate-pglite.test.ts",
  // (Carril E) la base rechaza fotos duplicadas, orden repetido y `sort_order`
  // negativo (migración 0371).
  "db/__tests__/mantencion-photo-constraints.test.ts",
  // D1 (auditoría 2026-11): GC de fotos huérfanas de mantención y su cron.
  "lib/__tests__/mantencion-photo-gc-pglite.test.ts",
  // Aprobaciones (CHART-030): la edad de la cola en días civiles de Chile — fila, contadores y filtro `?antiguedad=` comparten una sola fórmula SQL.
  "app/(app)/aprobaciones/queue-age-pglite.test.ts",
  // SRE-10 (M23, D40): el aprobador ve cuánto hay en bodega (sólo la cantidad) antes de aprobar la compra.
  "app/(app)/aprobaciones/page-stock-pglite.test.ts",
  // SRE-10 (M23, D40): Compras ve cuánto hay en bodega (sólo la cantidad) antes de armar la OC.
  "app/(app)/compras/nueva/page-stock-pglite.test.ts",
  // Combustibles › Fuentes (CHART-022): mapa de cobertura por mes (Copec, telemetría, OnWay), alcance por permiso y faena, día civil de Chile.
  "lib/combustibles/__tests__/coverage-matrix-data-pglite.test.ts",
  // CHART-022 (Fase 4): meses sin datos del proveedor o parciales de la ventana de un gráfico de combustible, con alcance por faena.
  "lib/combustibles/__tests__/coverage-notice-data-pglite.test.ts",
  // Prevención › Inspecciones (CHART-010): serie mensual de cumplimiento ponderada por ítems, alcance de faenas, mes civil de Chile.
  "lib/__tests__/prevention-inspection-trend-pglite.test.ts",
  // Prevención › Alcotest (CHART-010): serie mensual agregada en SQL (sólo conteos), alcance de faenas, mes civil de Chile, y la lista sin cargar la tabla entera.
  "lib/__tests__/prevention-alcotest-trend-pglite.test.ts",
  // Prevención › PPA (CHART-011): serie mensual y ranking por faena de la tasa de detención — alcance, fecha de llenado (LEAST filled_at/created_at), mes civil de Chile.
  "lib/__tests__/ppa-rate-series-pglite.test.ts",
  // PDTP › Cierres (CHART-008): datos del calendario faena × mes — alcance, cierre de cualquier versión del año, reabierto no cuenta, baja de la faena, borrador sin activar.
  "lib/__tests__/pdtp-closure-calendar-pglite.test.ts",
  // CPHS (CHART-008): meses con acta cerrada por comité — alcance, mes civil de Chile, sólo cerradas.
  "lib/__tests__/prevention-cphs-session-months-pglite.test.ts",
  // Prevención (CHART-008): lector común del calendario de simulacros, CGRD e higiene — alcance, faenas inactivas, estado real, plan vigente.
  "lib/__tests__/prevention-program-calendar-pglite.test.ts",
  // Bodega (CHART-035): consumo de 90 días por faena y producto (efecto sobre el saldo, reverso de anulaciones) y movimientos del saldo; alcance de faenas, día civil de Chile.
  "lib/__tests__/bodega-stock-coverage-pglite.test.ts",
  // Compras › DTE (CHART-034): OC por mes y estado de conciliación con el monto por facturar, y cobertura de DTE por período; alcance de faenas.
  "lib/__tests__/compras-dte-reconciliation-pglite.test.ts",
  // Bodega › Guías (CHART-037): tiempo hasta confirmar por destino (mediana, P90, n) y antigüedad de las guías por confirmar; alcance de faenas.
  "lib/__tests__/bodega-guide-transit-pglite.test.ts",
  // Combustibles › Consumo (CHART-016): rendimiento por mes desde las lecturas de medidor de Copec, alcance por faena y mandante, hueco sin datos del proveedor, reset aceptado.
  "lib/combustibles/control/queries/meter-rates.test.ts",
  // Combustibles › Consumo (small multiples): evolución de litros por equipo y período, alcance por faena, ventana de meses y patente fuera de la flota.
  "lib/combustibles/__tests__/evolution-by-vehicle-pglite.test.ts",
  // ── Auditoría de combustibles 2026-11-05 · las cinco suites del plan ───────
  // El registro es del carril E, así que ningún otro carril edita este archivo:
  // las suites A–D se escriben en sus carriles y quedan cubiertas por
  // `npm run test:pglite` sin tocar nada más. El comentario de cada una dice
  // qué hallazgo de `qa/reports/2026-11-05-auditoria-combustibles-codigo.md`
  // protege, para que se pueda revisar la cobertura del plan de un vistazo.
  // (A) serie canónica: el lock por equipo y el lost update de `recomputeVehicleSeries` (§2.1).
  "lib/__tests__/fuel-serie-concurrencia-pglite.test.ts",
  // (B) TAE: ciclo, sellos y la reversa de un lote que ya no borra el historial (§2.4, §2.6, §2.7).
  "lib/__tests__/fuel-tae-ciclo-sellos-pglite.test.ts",
  // (C) ingesta Copec: cobertura del período, correcciones del proveedor y barrido (§4.1–§4.8).
  "lib/__tests__/fuel-copec-ingesta-pglite.test.ts",
  // (D) consultas de período: mes civil de Chile y límites de la ventana (§3.3 y seguimiento de gráficos).
  "lib/__tests__/fuel-consultas-periodo-pglite.test.ts",
  // (E) las claves e integridad del esquema que agregaron las migraciones 0372/0373:
  // despachos (E1), cargas operacionales (E2), vínculos abiertos (E3), sellos (E4),
  // guía Copec compartida (E5), cobertura cerrada con incidencias (E6) y FK de cuentas (E7).
  "db/__tests__/fuel-integridad-constraints.test.ts",
  // Repuestos vinculados al equipo y a la OT (2026-11-07).
  "lib/__tests__/repuestos-vehicle-link-pglite.test.ts",
  "lib/__tests__/request-vehicle-options-pglite.test.ts",
  "lib/__tests__/repuestos-draft-vehicle-pglite.test.ts",
  "lib/__tests__/repuestos-quotation-threshold-pglite.test.ts",
  "lib/__tests__/mantencion-work-orders-parts-pglite.test.ts",
  "lib/__tests__/operational-control-purchases-pglite.test.ts",
  "lib/__tests__/vehicle-purchase-history-pglite.test.ts",
  "lib/__tests__/receiving-parts-notification-pglite.test.ts",
  // Series correlativas EV-AAAA-NNNN / INSP-AAAA-NNNN: migración 0380 (renumeración
  // idempotente con legacy_code y secuencias en su máximo) y emisión de los servicios.
  "lib/__tests__/prevention-correlative-codes-pglite.test.ts",
  // Resto de las familias (CAPA, CPHS, RD, PE, PT, CGRD, RPT, CMP, COORD/FISC/OAL):
  // migración 0381, con la forma aleatoria exacta de cada una y el catálogo intacto.
  "lib/__tests__/prevention-correlative-codes-families-pglite.test.ts",
  // GPS OnWay: un snapshot sin equipos es una falla en la bitácora, no un éxito
  // con 0 equipos (así se escondió el GPS detenido del 2026-11-02 al 11-08).
  "lib/integrations/onway/onway-sync-pglite.test.ts",
  // Refresco en vivo de Monitoreo GPS: una lectura por minuto como mucho, sin
  // adelantarse al cron ni escribir en su bitácora.
  "lib/integrations/onway/onway-live-pglite.test.ts",
  // Refresco en vivo de Wialon cada 10 s: separación compartida, ventana del cron, lock y marca de captura.
  "lib/integrations/wialon/wialon-live-pglite.test.ts",
  // Catálogo de repuestos (fase 2): orden por vehículo, N° de parte duplicado,
  // inactivos excluidos, SKU RPT-NNN y ficha con historial de precio.
  "lib/__tests__/spare-parts-catalog-pglite.test.ts",
  // Catalogar al comprar (T7) y precio al emitir (T8): el productId de la línea
  // llega a la OC y a la solicitud (también al remanente), y la emisión deja el
  // precio del repuesto en el catálogo con fuente purchase_order.
  "lib/__tests__/spare-parts-oc-link-pglite.test.ts",
  // Catalogar al comprar (FF-6): el vínculo de la hoja «Catalogar» se guarda en
  // el ítem al elegirlo (sobrevive a la recarga), se quita desde la línea y no lo
  // deshace eliminar o anular una OC; «crear y vincular» es una sola transacción.
  "lib/__tests__/spare-part-item-link-pglite.test.ts",
  // Catálogo de repuestos: la categoría «Repuestos» no admite productos comunes
  // y su slug no se cambia (/admin/productos).
  "lib/__tests__/admin-categoria-repuestos-pglite.test.ts",
  // Precio de un ítem con tallas: un cambio en la ficha de una talla llega a toda la familia.
  "lib/__tests__/precio-familia-variantes-pglite.test.ts",
  // Indicadores GPS (/flota/indicadores): avance de medidor por día sin encadenar
  // proveedores, viajes por día chileno, alertas clasificadas y alcance por faena.
  "lib/services/fleet-gps-indicators-pglite.test.ts",
  // Informe diario de flota (Jefatura): ventana D-1, excesos, aviso de zona habitual, ralentí y resumen.
  "lib/services/fleet-daily-report-pglite.test.ts",
  // Gráficos del Panel de combustible (/combustibles): cifras del Panel con
  // filtro de faena (paridad con `getPanelFigures`), litros por faena y por tipo
  // de equipo.
  "lib/combustibles/indicators/queries.test.ts",
  // Gráficos del Panel de mantención (/mantencion/panel): OT creadas, cerradas y en
  // cola por balde, pautas, días fuera de servicio y alcance por faena.
  "lib/services/mantencion/indicators-pglite.test.ts",
  // Sección «Reportes de equipos» del Panel de mantención: esperados y recibidos por fecha de
  // turno, firmas, horas, fallas abiertas con su antigüedad y alcance por faena.
  "lib/services/mantencion/reporte-equipos-pglite.test.ts",
  // Estadías por faena: el invariante `fuel_vehicles.worksite_id` = faena de la estadía abierta,
  // hecho cumplir por triggers diferidos, y las filas GPS que ya no arrastran la faena.
  "lib/__tests__/fleet-worksite-stays-pglite.test.ts",
  // Faena del día según la estadía y recorrido del equipo con el traslado que abrió cada una.
  "lib/__tests__/fleet-stays-pglite.test.ts",
  // Combustible por la faena del día: ralentí, medidor y mapa de calor de un equipo trasladado a mitad de período.
  "lib/__tests__/fleet-stays-combustible-pglite.test.ts",
  // Reconstrucción del recorrido por faena: la evidencia de dónde estuvo el equipo (sólo las
  // fuentes admitidas, con el día chileno) y el orquestador en seco y con --apply.
  "lib/__tests__/fleet-stay-evidence-pglite.test.ts",
  "lib/__tests__/fleet-stay-reconstruction-run-pglite.test.ts",
  // Servicio de traslado de equipos: la única puerta que cambia la faena (estadías, asignaciones
  // de proveedor, GPS desde la medianoche chilena, historial de Mantención) y su anulación.
  "lib/__tests__/fleet-transfers-pglite.test.ts",
  // Re-verificación de Copec desde el mes de un traslado retroactivo (sólo mueve el inicio hacia atrás).
  "lib/__tests__/copec-recheck-pglite.test.ts",
  // Traslado de equipos: casos de anomalía con la faena del evento e importador de consumos por estadía.
  "lib/__tests__/traslado-anomalias-importador-pglite.test.ts",
  // «Incorporar desde la flota» a otra faena es un traslado; un UPDATE directo de la faena lo frena la base.
  "lib/__tests__/mantencion-incorporate-transfer-pglite.test.ts",
  // Importación de consumos en modo «todas las faenas»: la faena es la del período, no la de hoy.
  "lib/__tests__/traslado-importador-todas-pglite.test.ts",
  "lib/__tests__/app-visits-pglite.test.ts",
  // TI › Apps del teléfono: avisos de las PWA (ruta pública, cuotas, upsert) y
  // las lecturas de TI (estado, demora, uso, accesos, alcance por faena).
  "lib/__tests__/pwa-heartbeat-pglite.test.ts",
  "lib/__tests__/field-apps-overview-pglite.test.ts",
  // Reglas de alertas OnWay tras un traslado: la alerta se procesa en la faena del día en que
  // ocurrió y una alerta que falla queda bloqueada sin detener la cola.
  "lib/integrations/onway/onway-automation-pglite.test.ts",
  // Un intento de clave que sólo se demoró no cuenta como rechazo.
  "lib/integrations/onway/onway-run-attempts-pglite.test.ts",
  // Turnos y ralentí (docs/superpowers/plans/2026-11-20-turnos-ralenti.md): esquema, sync de tramos
  // por hora, registro de turnos y lecturas de las tres vistas.
  "lib/fleet/shifts/schema-pglite.test.ts",
  "lib/integrations/visionlink/visionlink-hourly-sync-pglite.test.ts",
  "lib/services/fleet-shifts-pglite.test.ts",
  "lib/fleet/tolls/tolls-pglite.test.ts",
  "lib/services/fleet-shifts-views-pglite.test.ts",
  // Uso personal de equipos: tabla y trigger contra solapes, regla común (SQL), servicio con
  // auditoría, combustible/OC/km/litros/rendimiento de gestión sin esos días, y pagos intactos.
  "lib/__tests__/personal-use-schema-pglite.test.ts",
  "lib/__tests__/personal-use-sql-pglite.test.ts",
  "lib/__tests__/fleet-personal-use-pglite.test.ts",
  // «Exportar calidad» de Copec: sólo las filas de las faenas de quien exporta.
  "lib/__tests__/fuel-provider-quality-export-scope-pglite.test.ts",
  // Catálogos que el administrador de contrato recibió del jefe de mantención, acotados a sus faenas.
  "lib/__tests__/admin-contrato-catalogos-scope-pglite.test.ts",
  "lib/__tests__/personal-use-fuel-sql-pglite.test.ts",
  "lib/__tests__/asset-fuel-summary-personal-use-pglite.test.ts",
  "lib/__tests__/vehicle-purchase-personal-use-pglite.test.ts",
  "lib/__tests__/fleet-gps-indicators-personal-use-pglite.test.ts",
  "lib/__tests__/fuel-management-views-personal-use-pglite.test.ts",
  "lib/__tests__/fleet-analytics-personal-use-pglite.test.ts",
  "lib/__tests__/fuel-liters-personal-use-pglite.test.ts",
  "lib/__tests__/performance-personal-use-pglite.test.ts",
  "lib/__tests__/personal-use-payments-unchanged-pglite.test.ts",
  "lib/__tests__/fuel-records-personal-use-pglite.test.ts",
  "lib/__tests__/tae-anomalies-personal-use-pglite.test.ts",
  "lib/__tests__/consumption-exact-personal-use-pglite.test.ts",
  // Trinorma (2026-11-21): migración 0398 y su reversión, y una suite por paquete de trabajo.
  "db/__tests__/trinorma-0398-pglite.test.ts",
  "db/__tests__/trinorma-0399-pglite.test.ts",
  "lib/__tests__/trinorma-maestros-pglite.test.ts",
  "lib/__tests__/vehiculo-estado-pglite.test.ts",
  // Catálogo de empresas propietarias en Administración: renombre sin chocar con el propio nombre,
  // tipo, activar/desactivar con equipos que la conservan, recuento y auditoría.
  "lib/__tests__/fleet-owners-catalog-pglite.test.ts",
  "lib/__tests__/trinorma-consolidado-pglite.test.ts",
  "lib/__tests__/trinorma-ot-pglite.test.ts",
  // Ficha con el camión (2026-12-31): partes del equipo que fallan y «¿Puede seguir trabajando?» en la OT.
  "lib/__tests__/ot-partes-y-detencion-pglite.test.ts",
  "lib/__tests__/ficha-resumen-pglite.test.ts",
  // Miniatura de cada camión en la lista de Flota (2026-12-31): la clave del dibujo sale de la ficha de Mantención o, sin ella, de la flota.
  "lib/__tests__/fleet-overview-drawing-pglite.test.ts",
  // «Ir a…» (Ctrl K): los equipos que cada persona puede abrir, según área, interruptores y faena.
  "lib/__tests__/vehicle-search-pglite.test.ts",
  "lib/__tests__/trinorma-tablero-pglite.test.ts",
  // Tablero de mantención estilo Looker (2026-11-23), partido por pestaña (UI-TRV-6): cada suite migra su base y el seed común está en lib/__tests__/mantencion-looker-fixtures.ts.
  "lib/services/mantencion/looker/looker-pglite-pestanas.test.ts",
  "lib/services/mantencion/looker/looker-pglite-correctivo.test.ts",
  "lib/services/mantencion/looker/looker-pglite-correctivo-auditoria.test.ts",
  "lib/services/mantencion/looker/looker-pglite-unidad.test.ts",
  // Ficha de un equipo en Preventivo: pautas, lo no realizado con o sin motivo y alcance por faena (2026-11-27).
  "lib/services/mantencion/looker/equipment-check-detail-pglite.test.ts",
  // «Exportar Excel» de las pestañas Looker: filtros de la URL, alcance por faena y filas sin paginar (2026-11-24).
  "lib/services/mantencion/looker/looker-export-pglite.test.ts",
  "lib/__tests__/mantencion-trabajos-corte-pglite.test.ts",
  "lib/__tests__/mantencion-work-orders-traslado-pglite.test.ts",
  "lib/__tests__/mantencion-hoja-vida-sigue-equipo-pglite.test.ts",
  "scripts/__tests__/apply-trinorma-equipos-faltantes-pglite.test.ts",
  // Camiones de producción a horas en Mantención, Biodiversa en km (2026-11-25).
  "scripts/__tests__/apply-medidor-camiones-2026-11-pglite.test.ts",
  "scripts/__tests__/apply-trinorma-lecturas-preventivas-pglite.test.ts",
  // ── Notas de pedido y repuestos con stock (ADR mantención 0001, 2026-11-26) ──
  // Núcleo de reservas: aportar, consumir, rebajar, liberar y revertir.
  "lib/__tests__/mantencion-parts-allocations-pglite.test.ts",

  // NP · L1 bodega: recepción, guías y anulaciones (suites de la línea debajo de esta ancla).
  "lib/__tests__/np-receiving-stock-pglite.test.ts",
  // Reversas de Bodega y notas de pedido (D19 a D21): anular una recepción o una guía y cotejar una guía recalculan la
  // nota; un ajuste que rebaja una reserva devuelve sus líneas a pendiente en un segundo paso con los bloqueos en orden.
  "lib/__tests__/np-bodega-reversas-pglite.test.ts",

  // NP · L2 compras: solicitud desde NP y catalogación obligatoria.
  "lib/__tests__/np-purchase-request-link-pglite.test.ts",

  // NP · L3 notas de pedido: servicio, sync y catálogo del teléfono.
  "lib/__tests__/np-parts-notes-pglite.test.ts",
  // Reglas de las notas de pedido (NP4-1 a NP4-6): rechazo de la compra, «por resolver», saldo parcial y liberación de reservas.
  "lib/__tests__/np-reglas-pglite.test.ts",

  // NP · L4 consumo: registro, anulación, cierre de OT y conciliación.
  "lib/__tests__/np-consumption-pglite.test.ts",
  // ADR 0001 (2026-11-27): transiciones de cabecera, historial append-only, backfill 0405 y notas sin OT.
  "lib/__tests__/np-transiciones-pglite.test.ts",
  "lib/__tests__/np-sin-ot-pglite.test.ts",
  // Notas en estado final (cerrada, rechazada, anulada): una persona no resuelve, rechaza ni compra sus líneas, y el prellenado de la
  // solicitud (?np=) exige la faena en el alcance (view_own por autoría no basta).
  "lib/__tests__/np-estados-finales-pglite.test.ts",
  // Revisión de «Notas de pedido ERP»: la compra real de líneas sin OT (borrador y envío de la solicitud, equipo de cargo que dejó de
  // servir) con el aviso al autor al llegar a la faena, y los estados que salen del historial (aceptada, espera con OT que termina,
  // importadas «Cerradas»), el recálculo de las notas anteriores a 0405 y el alta en faena cerrada.
  "lib/__tests__/np-compra-sin-ot-pglite.test.ts",
  "lib/__tests__/np-estados-historial-pglite.test.ts",
  // Importación de las notas de CHOME ERP: simulación sin escritura, evento «migrada» único, idempotencia por external_ref.
  "lib/__tests__/np-import-chome-pglite.test.ts",
  // «Mis pendientes» de Mantención: siete tipos de fila repartidos entre quienes pueden resolverlos, avisos del menú
  // que salen de la misma cola, escalamiento por faena, equipo trasladado y resiliencia. Aislada: ninguna otra suite de
  // la cola siembra `mant_*`.
  "lib/__tests__/operational-work-queue-mantencion-pglite.test.ts",
  // El número del menú «Notas de pedido» por rol (D34): manage = por revisar, sólo purchase = «En compra» sin OC activa,
  // sólo view_own = las propias «En espera»; manda el de mayor rango.
  "lib/__tests__/operational-work-queue-notas-badge-pglite.test.ts",

  // NP · L5 app del mecánico (si alguna suite del cliente usa PGlite).
  // «Mis notas» del catálogo del teléfono: sólo las propias (con y sin OT), ventana de 30 días, motivos, avance de lo
  // recibido sin OT, centros de costo, permiso de pedir, huella del catálogo y el pedido sin OT que arma la app.
  "lib/__tests__/np-catalogo-propias-pglite.test.ts",

  // NP · L6 jefatura web.
  // Bandeja (R14) y exportación a Excel (R16): filtros por estado exacto, urgencia, fechas de Chile, solicitante, equipo y repuesto;
  // el alcance que ningún filtro amplía; el detalle (historial, espera, acciones, modo lectura de view_own) y el libro.
  "lib/__tests__/np-bandeja-export-pglite.test.ts",

  // NP · Fase 2 (puntos 3 y 4): pestañas de la bandeja por el recorrido de la compra (Por revisar, En compra, En recepción, Cerradas),
  // antigüedad en días civiles de Chile desde el último evento, urgentes abiertas del alcance y el Excel que sigue la pestaña activa.
  "lib/__tests__/np-bandeja-pestanas-pglite.test.ts",

  // NP · Fase 2 (D30 a D33): aceptar la nota = aprobar su compra (solicitud aprobada o en borrador por la regla de cotización,
  // alcance, permiso y fallos del envío) y las decisiones por línea en lote desde la bandeja (comprar, sacar de bodega, rechazar).
  "lib/__tests__/np-enviar-a-compra-pglite.test.ts",
  "lib/__tests__/np-enviar-a-compra-guardas-pglite.test.ts",
  // NP-7 (F17, D32): de la solicitud de una nota aprobada a la OC en borrador sin el formulario (proveedor y precio de la nota, catálogo, alcance).
  "lib/__tests__/np-borrador-oc-pglite.test.ts",
  // El alcance de una nota (faena de la nota o actual de su equipo) es el mismo al gestionar, precargar y comprar a mano.
  "lib/__tests__/np-alcance-equipo-trasladado-pglite.test.ts",
  "lib/__tests__/np-lote-lineas-pglite.test.ts",
  "lib/__tests__/np-desde-ot-aprobacion-pglite.test.ts",
  // ADR 0001 D41: la nota de quien aprueba sale sola a Compras (web y teléfono), salvo lo que la bodega ya cubre.
  "lib/__tests__/np-propia-sin-aprobacion-pglite.test.ts",
  // ADR 0001 D42: los equipos de un depósito los atiende quien puede trasladar equipos, sin tenerlo asignado; en Prevención no cuenta.
  "lib/__tests__/depositos-alcance-pglite.test.ts",

  // NP · R9: notas de pedido y consumos de repuestos en la hoja de vida del equipo.
  "lib/__tests__/equipment-parts-pglite.test.ts",

  // NP · L7 bodega: vistas, trazabilidad y exportaciones.
  "lib/__tests__/bodega-repuestos-vistas-pglite.test.ts",

  // Auditoría CO 2026-11-28 · L7: la TAE rechaza lecturas fuera de rango y conflictos de envío.
  "lib/__tests__/fuel-tae-l7-pglite.test.ts",
  // Auditoría CO 2026-11-28 · L6: operaciones en lote, reversa de consumos, auditoría atómica y costo/estadía del Panel.
  "lib/__tests__/co-l6-operaciones-batch-pglite.test.ts",
  "lib/__tests__/co-l6-consumos-revert-pglite.test.ts",
  "lib/__tests__/co-l6-auditoria-atomica-pglite.test.ts",
  "lib/__tests__/co-l6-panel-costo-estadia-pglite.test.ts",
  "lib/__tests__/mantencion-pautas-alcance-pglite.test.ts",
  // UI-EQ-1 (P0a): «Nuevo equipo» sobre un vehículo de la flota rechaza lo que no calza y no toca la identidad de la flota.
  "lib/__tests__/mantencion-equipo-nuevo-en-flota-pglite.test.ts",
  // UI-PAN-7, UI-PAN-8, UI-PAN-19, UI-PAN-21, UI-HIS-1, UI-HIS-16 y UI-TRV-2 (P1f): servicios de datos del Panel y del Historial.
  "lib/__tests__/mantencion-trabajos-panel-pglite.test.ts",
  // UI-FIC-12 (P1f): opciones de equipo de una OT con filtro por equipo en SQL.
  "lib/__tests__/mantencion-ot-opciones-equipo-pglite.test.ts",
  // P2f (UI-PAU-8, UI-PAU-9, UI-PAU-4): asignación por cambios, aviso sin pauta y eliminación de pautas.
  "lib/__tests__/mantencion-pautas-asignacion-pglite.test.ts",
  // P3e (UI-TRV-6): idempotencia de la confirmación de la importación de equipos (dos corridas iguales, cero diferencias).
  "lib/__tests__/mantencion-equipment-import-idempotencia-pglite.test.ts",
  // UI-PAN-6 (hitos de la preventiva, 0407): tabla mant_record_milestones, columna de la declarada y sus CHECK.
  "lib/__tests__/mantencion-hitos-migracion-pglite.test.ts",
  // UI-PAN-6: registro de una preventiva con hitos (pendiente, atraso, salto con permiso y auditoría, payload anterior, orden).
  "lib/__tests__/mantencion-hitos-registro-pglite.test.ts",
  // UI-PAN-6: los hitos en lo que se ve (hoja de vida, detalle, lista y filtros, Excel de registros y de equipos, fila del Panel).
  "lib/__tests__/mantencion-hitos-vistas-pglite.test.ts",
  // UI-PAN-6: backfill de los hitos (primera calzada, salto sin decisión, declarada, idempotencia, ensayo, reanudación) y confirmación de jefatura.
  "lib/__tests__/mantencion-hitos-backfill-pglite.test.ts",
  // Pendiente 1 (2026-12-02): «Registro sin OT» desde la fecha de corte (regla, filtro, columna, ficha, «Por revisar» y alcance).
  "lib/__tests__/mantencion-registro-sin-ot-pglite.test.ts",
  // VisionLink fallas y estado del equipo (0413): upsert idempotente por fault_key, autocarga de 24 meses en ventanas,
  // ventana rechazada sin tumbar las demás y reescritura de la foto del equipo por serie.
  "lib/integrations/visionlink/visionlink-health-sync-pglite.test.ts",
  // VisionLink fallas y estado en Mantención: cruce por serie (mayúsculas y espacios), grupos de falla de 90 días,
  // falla que se repite, equipo sin reportar y alcance de faenas del contador del Panel.
  "lib/__tests__/equipment-telematics-pglite.test.ts",
  // Normalización de marcas de la flota (2026-12): reglas, fusión de marcas duplicadas del catálogo, simulación e idempotencia.
  "lib/__tests__/fleet-brands-2026-12-pglite.test.ts",
  // Ajustes de negocio (fundación): lectura/escritura/auditoría sobre system_settings.
  "lib/__tests__/settings-core-pglite.test.ts",
  // Ajustes de negocio (fundación): vigencias de IVA/IEC y protección del histórico.
  "lib/__tests__/setting-rate-versions-pglite.test.ts",
  // Ajustes de negocio (frentes paralelos).
  "lib/__tests__/ajustes-bodega-facturacion-pglite.test.ts",
  "lib/__tests__/ajustes-fuel-pglite.test.ts",
  "lib/__tests__/ajustes-maintenance-pglite.test.ts",
  "lib/__tests__/ajustes-ops-pglite.test.ts",
  "lib/__tests__/ajustes-prevention-pglite.test.ts",
  "lib/__tests__/ajustes-purchasing-pglite.test.ts",
  "lib/__tests__/ajustes-taxes-pglite.test.ts",
  "lib/__tests__/ajustes-ti-pglite.test.ts",
  // F42: desde cuándo está cada ítem en su etapa y cuándo llega su OC.
  "lib/__tests__/request-stage-info-pglite.test.ts",
  // AV-4: web push (upsert por endpoint que reasigna, suscripción de la app ligada a su credencial, push sólo de filas insertadas).
  "lib/__tests__/push-subscriptions-pglite.test.ts",
  // AV-5: revocar la credencial de un dispositivo borra su suscripción push, y sólo la suya.
  "lib/__tests__/push-revoke-device-pglite.test.ts",
  // M11: renovación deslizante de la credencial del teléfono (nunca una revocada o vencida; bitácora; carrera con la revocación).
  "lib/__tests__/mantencion-credencial-renovacion-pglite.test.ts",
  // Recursos Humanos (0440): licencias sin texto, rechazo con motivo, un saldo inicial por persona, ids de Talana y archivos cifrados.
  "db/__tests__/hr-constraints.test.ts",
  // Quién ejecuta, a quién se avisa y quién aprueba en la faena.
  "lib/services/hr/actor-pglite.test.ts",
  // Traslado desde Talana (repetirlo no cambia nada, respeta lo corregido a mano, fija el saldo al abrir), faenas y envíos.
  "lib/integrations/talana/hr/hr-transfer-pglite.test.ts",
  "lib/services/hr/worksites-pglite.test.ts",
  "lib/services/hr/talana-outbox-pglite.test.ts",
  // Ausencias (nadie resuelve lo suyo, salud oculta, choques), saldos, quién resuelve y cola de pendientes.
  "lib/services/hr/absences-pglite.test.ts",
  "lib/services/hr/approvals-pglite.test.ts",
  "lib/services/hr/balances-pglite.test.ts",
  "lib/__tests__/operational-work-queue-rrhh-pglite.test.ts",
  // Ficha, avisos diarios e invitaciones por faena con el rol fijo.
  "lib/services/hr/people-pglite.test.ts",
  "lib/services/hr/alerts-pglite.test.ts",
  "lib/services/user-invitations-pglite.test.ts",
  // Administrar usuarios no alcanza para entrar como un trabajador (ficha asociada, correo y enlace de invitación).
  "app/(app)/admin/usuarios/actions/worker-link-pglite.test.ts",
  // Documentos laborales cifrados: nadie abre uno ajeno y cada lectura queda registrada.
  "lib/services/hr/documents-pglite.test.ts",
  // Selectores de personas: las cuentas de sólo lo propio no se ofrecen como responsables ni destinatarios.
  "lib/auth/self-service-accounts-pglite.test.ts",
]
