# Auditoría de configurabilidad — qué debería editarse en Ajustes y hoy no se puede

**Fecha:** 2026-12-10
**Alcance:** toda la plataforma (Administración, Combustibles, Mantención, Prevención/SST, Compras/Bodega, Flota, TI, Facturación, Analítica/Reportes, Notificaciones y jobs).
**Método:** lectura de pantallas de ajustes, servicios `lib/`, constantes de negocio, esquema y crontab. Sin cambios de código ni de datos.

---

## 0. Línea base: qué SÍ se configura hoy

| Superficie | Qué gobierna |
|---|---|
| `/admin/configuracion` | Perfil de empresa (razón social, RUT, dirección, N° adherente) y límite de PDF |
| `/admin/parametros-operativos` | Faena-oficina, 10 parámetros `ops.*` (exportación, tolerancia CLP, cotizaciones, 3 de mantención, retención, adjuntos, evidencias PDTP) y motor PDF por documento |
| `/admin/correo-smtp` | Kill-switch de correos, API key Resend, prueba de envío |
| `/admin/plantillas` | Asunto y cuerpo de 2 plantillas (`invitation`, `notification`) |
| `/admin/almacenamiento` | Backend filesystem/Cloudreve, credenciales, carpeta SST, archivo de documentos generados |
| `/admin/backups` | Hora, retención, antigüedad máxima y timeout; destino Cloudreve |
| `/admin/modulos` | Encendido/apagado de módulos y submódulos |
| `/admin/roles`, `/admin/usuarios` | Permisos y preferencia de correo por usuario |
| `/admin/folios` | Solo corrige el próximo correlativo; no el formato ni la serie |
| `/admin/flota-catalogos` | `fleet.document.warning_days` (días de aviso de documentos de flota) |
| `/admin/{dte,talana}`, `/combustibles/ajustes`, `/flota/monitoreo`, `/facturacion/sincronizacion` | Credenciales e interruptores de integración |
| `/prevencion/incidentes/configuracion` | Política **interna** RE-20 (3/5/24/72/24 h y seguimiento 14 d) |
| `/prevencion/pdtp/...`, `/prevencion/inspecciones/programacion` | Metas, frecuencias e intervalos por programa/actividad |
| `/admin/taxonomia-sst`, `/admin/productos/familias` | Vigencia documental, días de distribución, vida útil EPP |

Todo lo que sigue son parámetros de negocio que hoy viven en código, en `.env` o en la base sin escritor.

---

## 1. Ajustes que ya existen pero NO gobiernan (deuda de configuración)

Estos son los hallazgos más graves: la pantalla promete un control que el sistema ignora.

| # | Ajuste | Realidad | Evidencia |
|---|---|---|---|
| 1 | `ops.export.max_rows` (100–100.000) | Los exportadores usan **10.000 fijo**: Reportes (`app/api/reportes/export/route.ts:21,56,86`), stock y kardex (`app/api/bodega/stock/export/route.ts:13`, `.../kardex/export/route.ts:13`). Facturación usa 5.000 (`lib/services/billing/export.ts:17`). Ningún archivo de producción lee el ajuste | `lib/services/system-settings.ts:28` |
| 2 | `ops.pdtp.evidence_max_mb` | La subida real corta en **25 MB fijo** (`app/api/prevencion/pdtp/evidence/route.ts:21,95`). Sin consumidores del ajuste | `lib/services/system-settings.ts:31,44` |
| 3 | `ops.pdtp.evidence_retention_days` | **No existe job de purga por retención**; el GC solo borra huérfanos con ventana de 24 h (`lib/services/pdtp/evidence-gc-policy.ts:15`) | `lib/services/system-settings.ts:32,45` |
| 4 | Umbrales de Analítica (`analytics:vehicle_monthly_anomaly_amount`, `supplier_concentration_pct`, `epp_recurring_delivery_count`) | Se **leen** (`lib/services/analytics-module/helpers.ts:214-227`), pero no hay setter, acción, pantalla ni seed. Solo se cambian por SQL | grep: únicos usos son lecturas |
| 5 | `ops.notifications.retention_days` | La purga solo ocurre si un administrador aprieta el botón (`app/(app)/admin/notificaciones/actions.ts:22`); no hay cron de purga | `lib/services/system-settings.ts:29` |
| 6 | `fuel:iec_fixed_rate` / `fuel:iec_variable_rate` | Se leen para calcular recargos (`lib/services/system-settings.ts:374-383` → `combustibles/actions-module/loads.ts:157,345`), pero **ningún código las escribe** y no hay pantalla. Hoy exige SQL/seed | `db/seed-combustibles.ts:50-51` |

---

## 2. Dinero, impuestos y documentos legales

| Parámetro | Valor actual | Evidencia | Criticidad |
|---|---|---|---|
| Tasa de IVA | 19 % por `TAX_RATE` (`.env`), en 4 fuentes distintas | `lib/order-totals.ts:22`, `lib/constants.ts:12`, `lib/env.ts:78`, `lib/services/billing/money.ts:169` | Alto |
| IVA en cargas de combustible | 19 % fijo, no usa `TAX_RATE` | `lib/combustibles/calculations.ts:35` | Alto |
| Tasas IEC fija/variable | 104,67 / 82,07 CLP/L solo en BD | ver §1.6 | Alto |
| Formato y series de folio | Prefijo, padding y año fijos; solo se corrige el correlativo | `lib/id.ts:17-20,28-35`, `lib/code-sequences.ts` | Medio |
| Folios MP-/MC-/OT- | Prefijo por faena auto-derivado e inmutable; fuera de `/admin/folios` | `lib/services/mantencion/worksites.ts:38,51-70`, `lib/mantencion/normalize.ts:83-96` | Alto |
| Motivo mínimo | 10 caracteres; 5 en guías y 10 inline en entregas | `lib/validation/reason-thresholds.ts:25`, `bodega/guias/[id]/guide-reconciliation.ts:23`, `entregas/actions.ts:194` | Medio |
| Retroactividad de entregas | 90 días; el mensaje pide confirmar un plazo que no existe | `lib/validation/operations.ts:284-300` | Alto |
| Pie/márgenes de PDF y firma | Fijos en código | `lib/pdf/page-options.ts:20-34` y cada documento imprimible | Medio |

---

## 3. Compras, repuestos y aprobaciones

| Parámetro | Valor actual | Evidencia | Criticidad |
|---|---|---|---|
| N° de cotizaciones exigidas | **3**, fijo | `lib/requests/quotation-requirement.ts:106,117` | Alto |
| Umbral de exención en Servicios | Nunca aplica (`thresholdClp: null`) | `submit-request.ts:84-86`, `request-form.helpers.ts:110-112` | Alto |
| Vía rápida | Solo urgencia `critical` + OT abierta/equipo no operativo | `lib/requests/quotation-requirement.ts:119` | Medio |
| Tope de aprobación por monto | **No existe**; aprueba quien tenga el permiso, sin tramos | `lib/approvals-queue.ts:26-48` | Alto |
| Aprobadores EPP / despacho | Roles por nombre, no por permiso | `app/(app)/aprobaciones/roles.ts:12-24` | Alto |
| Tolerancia CLP | Editable, pero 4 consumidores usan 1 peso fijo | `compras/dte/page.tsx:31`, `money-tolerance.ts:19,30`, `invoice-line-allocation-validation.ts:54`, `dte-candidates.ts:121` | Medio |
| Stock mínimo / punto de reorden | Retirado; bandas de cobertura fijas (90/3/30/7 días) | `lib/bodega/stock-coverage.ts:33-44` | Alto |
| Tolerancia de conteo físico | 0: cualquier diferencia genera ajuste | `lib/services/physical-inventory.ts:196-198` | Alto |
| Sobrerrecepción / sobrecompra | 0, sin margen | `lib/services/receiving.ts:445,451,507`, `purchase-orders-create.ts:272` | Medio |
| Alerta de OC atrasada | No existe: `estimatedDelivery` nunca se compara con hoy | `lib/validation/operations.ts:168` | Alto |
| Validez de cotización | No existe en el modelo | `db/schema/repuestos.ts:14-60` | Medio |
| Fallback de faena-oficina | 5 nombres fijos | `lib/services/dispatch-guides.ts:118-120` | Bajo |
| Despacho sugerido por tipo | Fijo por `requestType` | `solicitudes/use-request-form.ts:313,447` | Medio |
| Motivos de devolución EPP | 4 valores cerrados | `entregas/delivery-form.tsx:66` | Bajo |
| Límites de importación | 5 MB EPP / 10 MB catálogo, solo `.xlsx` | `admin/productos/actions/imports.ts:37,135` | Bajo |

---

## 4. Combustibles

| Parámetro | Valor actual | Evidencia | Criticidad |
|---|---|---|---|
| Tolerancias del ciclo de estanques | 2 % normal / 5 % advertencia, con comentario “pendiente hacer configurable” | `lib/combustibles/fuel-cycle.ts:16,20` | Alto |
| Umbrales del tablero de consumo | Variación 30 %, 30 transacciones, 30 días, 1,5× monto medio, 4 patentes, 3 consumos altos, 5 rendimientos cero | `lib/combustibles/consumption-dashboard.ts:77-106` | Alto |
| Límites de carga en terreno | 2.000 L de respaldo, 30 días de antigüedad, 15 min de reloj futuro, 62 días atrás | `lib/combustibles/field-load-rules.ts:17-21` | Alto |
| Tolerancia DTE ↔ carga | 1 peso | `lib/combustibles/fuel-dte-reconciliation.ts:32` | Medio |
| Aviso de estado de cuenta | 5 días antes; destinatarios por permiso | `lib/combustibles/notifications.ts:64,86-89` | Alto |
| Piso del barrido Copec | `COPEC_SYNC_START_DATE` (`.env`); la UI no puede ir más atrás | `lib/combustibles/copec-sync.ts:57-58,592` | Medio |
| Ventanas de rendimiento | CV 0,25; peor 10 %; banda 10 %; LPH 15 %; mínimo 2 muestras | `control/view-helpers.ts:15,17`, `meter-rate-view.ts:16`, `lph-comparison.ts:16`, `performance.ts:24` | Medio |
| Umbrales duplicados del motor | 5 muestras, k=1,5, máx. 25 km/L (no lee el ajuste) | `lib/combustibles/performance-statistics.ts:23,37`, `meter-performance.ts:24,71` | Medio |
| Ventana y presupuesto Copec | 6 períodos/corrida, 150 s, corrida colgada 20 min, 500 rechazos | `copec-sync.ts:88,91,99,156` | Medio |
| Canales/productos Copec | `TCT/TAE × diésel/bluemax` fijos | `copec-sync.ts:179,720` | Medio |
| Ventanas VisionLink | 14 días diario, 2 h horario, 7 días por tramo; salud 3 d/20/7 d/6 h | `visionlink-sync.ts:44,47`, `fleet/shifts/constants.ts:26,29,38`, `visionlink-health.ts:16-29` | Medio |
| Ralentí y turnos | Meta editable, pero turnos, márgenes y umbrales fijos | `fleet/shifts/constants.ts:7-38` | Medio |
| Retención de datos GPS | 30 días puntos / 24 meses resúmenes | `integrations/onway/onway-retention.ts:32-33` | Medio |

---

## 5. Mantención

| Parámetro | Valor actual | Evidencia | Criticidad |
|---|---|---|---|
| Umbral de “Próxima” | 15 % del intervalo base; gobierna el estado de toda la flota | `lib/mantencion/status.ts:12,84` | Alto |
| Tolerancia de salto de lectura | 5.000 km / 1.500 km-día; 300 h / 24 h-día | `lib/mantencion/readings.ts:64-67` | Alto |
| Hito de mantención | “A tiempo” 1 %, rojo 5 %, re-anclaje 2 bases, motivo mínimo 10 | `lib/mantencion/milestones.ts:61,64,166,176` | Alto |
| Preventiva duplicada | ≤ 7 días o < 10 % de la base | `lib/mantencion/status.ts:125-126` | Alto |
| Correctiva con muchas horas | 12 h | `records-create-validate-corrective.ts:15` | Medio |
| Actualización de equipo en taller | 2 días | `lib/mantencion/status.ts:133,169` | Alto |
| Escalado de “por revisar” | 7 días alto / 30 días crítico | `lib/services/mantencion/work-queue-sources.ts:333-334` | Medio |
| Vencimiento de seguro en Mantención | 30 días fijos, aunque Flota ya tiene `fleet.document.warning_days` | `lib/services/mantencion/equipment-life.ts:167` | Alto |
| Fecha de corte “Registro sin OT” | 2026-12-02 incrustada y duplicada en SQL | `records-filters.ts:54`, `records-query.ts:72` | Alto |
| Desfase sello/firma vs. recepción | 72 h | `records-filters.ts:88` | Medio |
| “Vencen en N días” del Panel | 7 días; tope de filtro 90 | `equipment-list.ts:90,93` | Medio |
| Límites de importación | 30 MB consolidado, 50.000 filas, 5 MB formularios, 25 MB reportes de turno, 10 MB fotos | `consolidated-workbook/types.ts:6`, `tables.ts:7`, `historical-workbook.ts:9-11`, `reportes-turno/_lib/queue.ts:69`, `device-and-photos.ts:20` | Medio |
| Lector de letra | Ventana ±14/1 días, tolerancia 60 m/24 h, 3 intentos/10 min, timeouts 180/5 s | `inspection-forms/header-read.ts:35,38,208,255-256`, `paper-reader-client.ts:23-24` | Medio |
| Requisitos de cierre de OT | Versión 1, texto mínimo 5, fotos obligatorias | `work-orders/closure-rules.ts:17-52` | Medio |

---

## 6. Prevención / SST

| Parámetro | Valor actual | Evidencia | Criticidad |
|---|---|---|---|
| Aviso de revisión MIPER y privacidad | 30 días fijos; el ajuste de flota no aplica | `lib/services/deadline-reminders.ts:59,291,331,388-391` | Alto |
| Recordatorios de obligaciones PDTP | 1 y 7 días | `lib/services/pdtp/obligations.ts:684` | Medio |
| Escalones de firma pendiente | 30/15/7 días + 5 hábiles | `lib/services/pdtp/reminders.ts:413-418` | Medio |
| Hallazgo alto/crítico sin CAPA | 48 h | `prevention-inspection-scheduler.ts:240` | Alto |
| Escalamiento de CAPA vencida | ≥ 3 días o prioridad alta/crítica | `prevention-capa-reminders.ts:123` | Alto |
| Plazo CAPA por criticidad | 3/7/15/30 días | `lib/prevention/inspections.ts:197-208` | Alto |
| Recadencia de acuse documental | 1/3/7 días | `prevention-document-ack-reminders.ts:23-32` | Medio |
| Mandato CPHS | 60/30/7 días | `prevention-cphs-reminders.ts:36` | Alto |
| Respuesta a derechos (Ley 21.719) | 30 días | `prevention-privacy.ts:57-67` | Alto |
| DIAT / carriles fatal | 24 h desde `knownAt`; fatal inmediato | `prevention-incidents.ts:464-468,571`, `lib/prevention/incidents.ts:404` | Alto |
| Aviso de notificación legal próxima | 6 h | `prevention-incident-reminders.ts:71` | Medio |
| Pesos del cumplimiento PDTP | 0,5/0,3/0,2, inmutables tras crear | `pdtp/programs.ts:475-477,536` | Alto |
| Plazo de actualización legal / falla crítica | 30 días | `prevention-risk-legal.ts:426,819` | Alto |
| Cierre de brechas Mutual | 60 días | `lib/prevention/cphs-certification.ts:36` | Medio |
| Umbrales de eficacia SST | 90 % eficaz / 70 % parcial; peso “Regular” 0,5 | `lib/sst/compliance.ts:18,87-109,206-266` | Alto |
| Límites de evidencia | RE-20 10 MB/50 MB/100 archivos; Prevención y documentos 25 MB | `lib/prevention/re20-attachment-limits.ts:5-12`, `prevention-evidence-upload.ts:41`, `prevention-documents/utils.ts:27` | Medio |
| Criticidades que obligan CAPA | `high`, `critical` | `lib/prevention/inspections.ts:912` | Medio |
| Flujo de aprobación PDTP | 2 pasos con segregación, sin pantalla | `lib/services/pdtp/approval-flow.ts:24-37` | Medio |

---

## 7. Flota, TI, Facturación y Analítica

| Módulo | Parámetro | Valor actual | Evidencia |
|---|---|---|---|
| Flota | “Sin señal” GPS | 3 días | `lib/fleet/shifts/constants.ts:23` |
| Flota | GPS atrasado en monitoreo | 15 min, duplicado | `lib/services/fleet-gps.ts:175,212` |
| Flota | Presets de turno | 06–14/14–22/22–06/06–18/18–06 | `fleet/shifts/constants.ts:44-51` |
| Flota | Rango de turnos | desde 2024-01-01, 31 días adelante | `lib/services/fleet-shifts.ts:33-34` |
| TI | SLA por prioridad | 24/48/120/240 h + aviso 24 h | `lib/services/ti/ticket-sla.ts:32-40`; réplica SQL en `queries.ts:270` |
| TI | Garantía | aviso 30 d / 90 d | `ti/warranty.ts:13-15`; 6 réplicas SQL |
| TI | Licencias | 14 d | `ti/license-renewal.ts:12` |
| TI | Reparación demorada | 14 d | `ti/repair-age.ts:8` |
| TI | Ticket sin actualización | 5 d | `ti/alerts.ts:193` |
| Facturación | Tolerancia y ventana de conciliación | 1.000 CLP / 60 días (solo `.env`) | `billing/config.ts:198-204` |
| Facturación | Piso histórico | 2024-01 (solo `.env`, se muestra en pantalla) | `billing/config.ts:42` |
| Facturación | Duplicados | 45 días / 1.000 CLP | `billing/duplicates.ts:53,55` |
| Facturación | Cobranza | 30 d sin gestión / 7 d por vencer | `billing/collections.ts:58,60` |
| Facturación | Tramos de deuda | 1–30/31–60/61–90/>90 | `billing/config.ts:212-218` |
| Analítica | Umbrales de alerta | 5.000.000 / 60 % / 3 | `analytics-module/helpers.ts:18,214-227` |
| Analítica | Período por defecto / tendencia | 30 días / 12 meses | `analytics-module/helpers.ts:31-40,107` |
| Reportes | Período por defecto | “mes” | `app/(app)/reportes/reportes-period.ts:24` |

---

## 8. Notificaciones y tareas programadas

- **Horarios:** los 34 jobs viven literales en `docker-compose.yml:428-535` (servicio `cron`). Cambiar la hora de un aviso exige editar el compose y redesplegar. No hay tabla ni pantalla.
- **Ventanas de aviso:** conviven 30 días fijos (MIPER, privacidad, garantía, protocolos), 14 (licencias TI, reparación), 7 (vencen pronto), 6 h (notificación legal), 5 días (combustible), 48 h (hallazgo sin CAPA), 3 días (CAPA) y 60/30/7 (CPHS). Solo Flota tiene ajuste.
- **Destinatarios:** atados a constantes de permiso; `sst-alerts` incluso usa IDs de rol literales (`rol-prev-faena`, `rol-admin-contrato`, `lib/services/sst-alerts.ts:126`). No hay override por alerta.
- **Canales:** in-app + correo global por usuario. No hay preferencia por tipo, digest, push ni webhook.
- **Plantilla de correo:** una sola para ~60 tipos, asunto `{{title}}`, remitente fijo (`lib/email/smtp.ts:15`, `email-template-render.ts:46-70`).
- **Reintentos:** `notifySafeWithRetry` existe pero no tiene llamadores (`notification-create.ts:213`).
- **Vigilancia de jobs:** `lib/cron-cadence.ts` es una copia manual del crontab; cambiarlo descuadra las alertas de “job detenido”.

---

## 9. Marca, seguridad y configuración global

| Parámetro | Valor actual | Evidencia |
|---|---|---|
| Logo, favicon, nombre y subtítulo | Fijos en código/svg | `components/layout/brand-mark.tsx:12-26`, `app/layout.tsx:40-47` |
| Colores de marca | Variables CSS | `app/globals.css:43,57-60,442` |
| Remitente de correo | `Plataforma Chome <plataforma@portalchome.cl>` | `lib/email/smtp.ts:15`, `smtp-settings.ts:16-17` |
| Cabecera/pie de correo | Color y textos legales fijos | `email-template-render.ts:24-66` |
| Zona horaria | `America/Santiago` en ~40 archivos + `TZ` | `lib/utils.ts:328-333` |
| Moneda y formato de fecha | CLP / `es-CL` / dd-mm-yyyy | `lib/utils.ts:9-16,308-333` |
| Intentos y bloqueo de login | 5 intentos / 15 min | `lib/services/rate-limit.ts:9-10` |
| Sesión y contraseña | 30 días (default) / mínimo 8 | `lib/auth/auth.ts:135`, `lib/validation/masters.ts:47,64` |
| Ruta y passphrase de respaldos | Solo `.env`; la pantalla solo muestra la ruta | `admin/backups/page.tsx:44`, `backup-run.ts:24-76` |
| Módulos | Se apagan/encienden, pero no se gobiernan crons ni integraciones | `lib/services/module-toggles.ts` |

**Nota:** `/admin/seguridad` no expone ningún parámetro de seguridad; solo permite liberar bloqueos y podar contadores.

---

## 10. Priorización recomendada

### Ahora — corrige promesas falsas y expone claves que ya existen
1. Hacer que `ops.export.max_rows` gobierne Reportes, stock y kardex (o retirarlo de la pantalla).
2. Conectar `ops.pdtp.evidence_max_mb` y `ops.pdtp.evidence_retention_days` (subida + job de purga).
3. Exponer en Ajustes las tasas IEC (`fuel:iec_*`) y los 3 umbrales de Analítica, que ya tienen lector.
4. Añadir job de purga de notificaciones o quitar la promesa de retención.
5. Corregir la tolerancia CLP: una sola fuente para bandeja DTE, conciliación y asignación de líneas.

### Después — dinero y plazos
6. IVA como ajuste único (OC, facturación y combustible) con historial de vigencia.
7. Reglas de cotización: N configurable, umbral aplicable a Servicios, vía rápida y tramos de aprobación por monto.
8. Plazos legales SST: DIAT, privacidad, MIPER, CPHS, CAPA y eficacia (con política RE-20 ampliada).
9. Tolerancias de inventario: conteo físico, sobrerrecepción y bandas de cobertura.
10. Umbrales de flota y TI: SLA, garantías, licencias, “sin señal” y reparación demorada.

### Tercera ola — operación y presentación
11. Umbrales de Mantención (15 %, saltos, hitos, taller, seguro, “sin OT”) y Combustibles (ciclo, tablero, límites de carga).
12. Horarios y ventanas de notificaciones; destinatarios por alerta; preferencias por tipo.
13. Marca (logo, nombre, remitente, pie de PDF), IVA visual, zona horaria y moneda.
14. Seguridad: política de sesión, contraseña y rate-limit.

### No abrir sin control
- Tolerancia del vínculo automático DTE↔factura (`money-tolerance.ts`): ampliarla permitiría enlazar facturas erróneas sin revisión.
- Invariante de faena por traslado (`FLEET_STAY_INVARIANT`): debe seguir siendo un flujo auditado, no un parámetro.
- Segregación de funciones de aprobaciones y PDTP: parametrizar “quién aprueba” por alerta no debe romper la independencia.

---

## 11. Veredicto crítico: qué merece REALMENTE ser configurable

No todo valor constante es un ajuste faltante. Un parámetro merece una pantalla sólo si cumple estas cinco condiciones:

1. **Cambia una decisión recurrente de negocio** (dinero, plazo, aprobación, seguridad), no sólo una presentación.
2. **Dos administraciones razonables elegirían valores distintos** según su política, contrato o temporada.
3. **Puede cambiar sin un release** y el cambio no rompe datos históricos.
4. **Tiene un dueño claro** y el cambio es auditable y reversible.
5. **No es un límite técnico, una regla legal fija ni una constante de integridad.**

Si falla una, no es un ajuste: es código, infraestructura o un dato por entidad.

### 11.1 Sí merecen (y con qué forma)

| # | Parámetro | Por qué merece | Forma correcta | Dueño |
|---|---|---|---|---|
| 1 | **Tasas IEC** (fija y variable) | Cambian por ley varias veces al año y afectan el monto de cada carga | Tabla de vigencias (`desde`, `hasta`, tasa), no un número único; recalcular sólo hacia adelante | Finanzas |
| 2 | **IVA** | Cambia por ley y hoy está en 4 fuentes; un cambio exige deploy | Valor versionado con vigencia; nunca aplicar retroactivamente a documentos emitidos | Finanzas |
| 3 | **Reglas de cotización** (N exigido, umbral, Servicios) | Política de compras que varía por monto y tipo; hoy "3" y Servicios exento son arbitrarios | Regla por tramo de monto y tipo, no un campo global | Compras/Gerencia |
| 4 | **Matriz de aprobación por monto** | Delegación de autoridad; hoy no existe y aprueba cualquiera con permiso | Tabla tramo → rol/permiso, con segregación | Gerencia |
| 5 | **Umbral "Próxima" de mantención** | Define el estado de toda la flota; 15 % es una decisión, no una verdad | Global con override por familia/pauta | Jefe de mantención |
| 6 | **Días de aviso de vencimientos** | Hoy conviven 5 constantes (flota 30, MIPER 30, TI 30/14, combustible 5) | Un ajuste por dominio, reutilizando el que ya existe para flota | Cada jefatura |
| 7 | **Plazos CAPA por criticidad + escalamiento** | Política de seguridad; 3/7/15/30 y "3 días" son decisiones | Versionado, con mínimos que no se puedan bajar | Prevención |
| 8 | **SLA de TI por prioridad** | El propio código lo declara "pendiente de confirmación" | Tabla prioridad → horas + aviso, una sola fuente (hoy hay réplica SQL) | TI |
| 9 | **Umbrales de alerta de Analítica** | Ya existen las claves y se leen; sólo falta la pantalla | Tres campos con rango y default | Gerencia/Analítica |
| 10 | **Retención de evidencias PDTP** | Política legal de conservación; hoy no hay job que la ejecute | Campo + job de purga real | Prevención/Legal |
| 11 | **Tolerancia y ventana de conciliación Chipax** | 1.000 CLP / 60 días deciden qué pago se propone contra qué factura | Dos campos versionados | Facturación |
| 12 | **Tolerancia del ciclo de estanques** | La propia constante pide "configurable por faena"; 2 %/5 % no sirve igual en toda faena | Global con override por faena/estanque | Combustibles |
| 13 | **Retroactividad de entregas** | 90 días es política operativa, no una regla técnica; hoy el mensaje pide un plazo que no existe | Campo con rango y auditoría | Bodega |
| 14 | **Alerta de OC atrasada** | El dato (`estimatedDelivery`) ya existe, pero no hay alerta ni umbral | Campo de días, junto con la alerta que hoy falta | Compras |
| 15 | **Retención de notificaciones** | Política de datos, pero de bajo impacto | Campo + job de purga; si no habrá job, retirarlo de la UI | Administración |

**Regla adicional:** cada uno de estos ajustes debe llevar dueño, default, rango, fecha de vigencia, auditoría y un consumidor verificable. Si falta el consumidor, es una promesa vacía (ver §1).

### 11.2 Sí, pero como dato por entidad o catálogo — no como ajuste global

Estos son parámetros legítimos, pero un campo global sería peor que no tenerlo:

| Parámetro | Forma correcta | Por qué no global |
|---|---|---|
| Stock mínimo / punto de reorden | Por producto/familia | Un mínimo global no distingue un EPP crítico de un consumible |
| Tolerancia de conteo físico | Por familia/producto, con aprobación | Un 0 global genera ajustes por ruido; un 5 % global esconde faltantes |
| Sobrerrecepción / sobrecompra | Por OC o proveedor | La tolerancia depende del proveedor y del tipo de ítem |
| Validez de cotización | Por cotización (falta en el modelo) | No es configuración: es un dato que hoy no se captura |
| Motivos de devolución EPP | Catálogo editable | Es un catálogo, no un número en Ajustes |
| Turnos y presets | Catálogo por faena | Los turnos varían por operación, no por empresa |
| Prefijo de folio por faena | Al crear la faena, inmutable después | Cambiarlo rompe trazabilidad y enlaces al kardex |
| Aprobadores EPP/despacho | Permisos y roles | Hoy hay nombres de rol hardcodeados; la solución es permiso, no una lista |
| Destinatarios de alertas | Roles/permisos, no correos | Una lista de correos por alerta se desactualiza y expone datos |
| Ventanas de retención GPS | Política con mínimos | 30 días/24 meses es retención de datos, no un umbral operativo |

### 11.3 No merecen ser configurables (aunque hoy duelan)

**Límites técnicos y de infraestructura.** Tamaños de archivo, filas máximas, timeouts, reintentos, concurrencia PDF/OCR, tamaños de página, lotes de barrido. Deben vivir en `.env`/infra o quedar fijos; exponerlos invita a configuraciones que tumban el servidor o corrompen importaciones.

**Reglas de integridad y antifraude.** Tolerancia del vínculo automático DTE↔factura (1 peso), desfase sello/firma (72 h), límites de carga en terreno (2.000 L, 30 días), invariante de faena, motivo mínimo de 10 caracteres. Aflojarlas no es "adaptarse al negocio": es permitir que datos incorrectos pasen sin revisión.

**Reglas legales fijas.** DIAT 24 h, plazo de respuesta de privacidad (30 días, sólo se podría endurecer), umbrales CPHS de 25/10 trabajadores, eficacia 90/70. La pantalla puede mostrarlas como referencia, pero no debe permitir empeorarlas.

**Metodología estadística.** CV 0,25, k=1,5, bandas de 10/15 %, umbral Jaccard 0,6, bandas de cobertura 90/3/30/7, pesos del cumplimiento PDTP. Cambiarlas altera todos los tableros y comparaciones históricas; si se abren, deben ser versionadas y con recálculo explícito, no un campo suelto.

**Presentación y preferencias de UI.** Márgenes de PDF, colores, zona horaria, moneda, formato de fecha, tramos de antigüedad de deuda, períodos por defecto. Son decisiones de producto o país, no políticas de negocio.

**Horarios de los 34 jobs.** El crontab es infraestructura: hacerlo editable en la UI permite apagar alertas críticas, solapar corridas y romper las guardas antilock. Lo que sí merece ajuste es la **hora de entrega visible** (resumen diario, recordatorio semanal) y la **ventana de anticipación**; no el `*/5` de cada sincronización.

**Marca y secretos.** Logo, nombre, colores y remitente no justifican una pantalla en una plataforma de una sola empresa; se cambian con despliegue. Ruta de respaldos y passphrase son infraestructura/secreto de host: nunca un campo editable desde la aplicación.

**Seguridad.** Rate-limit (5/15) y largo mínimo de contraseña son política de infraestructura/cumplimiento, no un ajuste de negocio. Si se exponen, sólo para endurecer, nunca para relajar.

### 11.4 Falsos ajustes: no crear más, corregir los existentes

| Ajuste | Veredicto |
|---|---|
| `ops.export.max_rows` | No es decisión de negocio. O se conecta a todos los exportadores con un techo duro, o se muestra como sólo lectura. Hoy miente |
| `ops.pdtp.evidence_max_mb` | Límite técnico. Unificar con los demás topes de evidencia y sacarlo de la pantalla de negocio |
| `ops.notifications.retention_days` | Política legítima, pero sin job es una promesa vacía. Implementar la purga o retirarlo |
| `analytics:*` | Sí merece (§11.1.9). Es el caso más limpio: claves existentes, lector existente, pantalla ausente |
| `fleet.default_vehicle_status` | Clave muerta. Eliminar, no exponer |
| `GENERATED_DOCS_ARCHIVE_ENABLED` | El `.env` pisa el switch de la UI. Es un bug de precedencia, no un ajuste faltante |

### 11.5 Shortlist recomendada (si hubiera que elegir sólo seis)

1. **IEC e IVA versionados por vigencia** — dinero y cumplimiento, el mayor retorno.
2. **Reglas de cotización + matriz de aprobación por monto** — control de gasto real.
3. **Días de aviso unificados** (flota, mantención, MIPER, TI, combustible) — elimina cinco constantes y arregla inconsistencias.
4. **Umbral "Próxima" + plazos CAPA + SLA de TI** — las tres decisiones operativas que hoy nadie puede ajustar.
5. **Umbrales de Analítica + tolerancia Chipax** — ya existen las claves o los valores; falta la pantalla.
6. **Retención de evidencias PDTP + tolerancia de estanques** — cierran dos promesas que hoy no se ejecutan.

Todo lo demás del inventario es real, pero **no todo debe convertirse en un campo**. Una plataforma con 200 ajustes es tan inoperable como una con cero: nadie sabe cuál mueve qué. La meta razonable es **menos de veinte políticas de negocio configurables**, cada una con dueño y consumidor, y el resto resuelto en código, catálogo o infraestructura.

---

## 12. Conclusión

La plataforma ya tiene el patrón correcto (`system_settings` + auditoría + formularios por permiso), pero lo aplica de forma desigual:

- **6 ajustes existen y no gobiernan nada** (deuda de configuración).
- **Los parámetros que mueven dinero y plazos legales** —IVA, IEC, N° de cotizaciones, tramos de aprobación, DIAT, privacidad, CPHS, SLA de TI— están en constantes o `.env`.
- **Los horarios de los 34 jobs** son inmutables desde la aplicación.
- **La marca y el remitente de correo** requieren deploy.

El esfuerzo de mayor retorno no es inventar una pantalla nueva, sino **cerrar el circuito de las claves que ya existen** y luego mover a `system_settings` los parámetros de dinero y plazo, que son los que hoy obligan a un desarrollador para un cambio de negocio.
