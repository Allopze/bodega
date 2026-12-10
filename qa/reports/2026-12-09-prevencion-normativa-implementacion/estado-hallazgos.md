# Estado de los 165 hallazgos de la auditoría UI/UX normativa de Prevención (2026-12-09)

Rama `feat/prevencion-normativa`, `HEAD` fb1ad0436 (54 commits sobre `main`). Sólo lectura: el estado sale de los informes de integración, las revisiones finales, la ronda de correcciones (C1 a C7 y 0420) y de comprobaciones en el código del worktree (grep de símbolos, rutas, migraciones y mensajes). No se corrieron pruebas ni puertas para armar esta tabla.

Los criterios de estado: **Resuelto** (el cambio está y cubre lo pedido), **Parcial** (falta algo que se nombra), **Pendiente**, **No se implementa** (decisión del plan), **Fuera del código** (depende de Prevención o de datos). «Resuelto» no incluye verificación de pantalla por hallazgo: eso lo dice el informe de QA.

## 1. Totales

| Estado | Cantidad |
|---|---|
| Resuelto | 136 |
| Parcial | 24 |
| Pendiente | 0 |
| No se implementa | 3 |
| Fuera del código | 2 |
| **Total** | **165** |

Por severidad:

| Severidad | Resuelto | Parcial | Pendiente | No se implementa | Fuera del código | Total |
|---|---|---|---|---|---|---|
| Crítico | 11 | 0 | 0 | 0 | 0 | 11 |
| Mayor | 53 | 13 | 0 | 0 | 0 | 66 |
| Menor | 54 | 7 | 0 | 0 | 1 | 62 |
| Observación | 18 | 4 | 0 | 3 | 1 | 26 |
| **Total** | **136** | **24** | **0** | **3** | **2** | **165** |

Por grupo:

| Grupo | Resuelto | Parcial | Pendiente | No se implementa | Fuera del código | Total |
|---|---|---|---|---|---|---|
| INC (Incidentes y coordinación) | 21 | 4 | 0 | 0 | 0 | 25 |
| PER (Personas: información, capacitación y EPP) | 20 | 4 | 0 | 2 | 0 | 26 |
| RIE (MIPER, mapa y emergencias) | 25 | 6 | 0 | 0 | 2 | 33 |
| PRG (Programa preventivo) | 25 | 2 | 0 | 0 | 0 | 27 |
| GOB (Gobierno, documentos y registros) | 21 | 4 | 0 | 1 | 0 | 26 |
| CTL (Inspecciones, permisos y CPHS) | 24 | 4 | 0 | 0 | 0 | 28 |

**Lectura de los críticos.** Los 11 críticos (INC-01 a INC-03, PER-01 a PER-03, RIE-01, PRG-01, PRG-02, GOB-01 y CTL-01) tienen su cambio en el código y pasaron la ronda de correcciones. Tres tienen reserva operativa que no es de código: el teléfono de Prevención hay que cargarlo en Departamento (INC-01/03), el PDTP 2026 sigue en borrador en prod y la compuerta de PRG-01 lo frenará hasta asignar ejecutores (FR-09), y Legal y RRHH debe confirmar que tiene poder de representante legal (PRG-02). PRG-01 además arrastra el defecto residual T1-9 (ver tabla).

**Defectos residuales conocidos que no cambian el estado.** (a) T1-9: los mensajes de error al enviar y activar el PDTP (`lib/services/pdtp/lifecycle.ts` líneas 371 y 515, `miperBlockers.join`) aún pueden nombrar faenas ajenas; (b) T0-H10 folio EV con huecos en carreras (INC-25); (c) T3-4 carrera de milisegundos al habilitar un permiso de izaje, sin test; (d) `createPermitType` manual sin auditoría (código previo); (e) migraciones: la 0416 de esta rama choca con la 0416 de `feat/reporte-equipos-carga-lote`, y quien se fusione segundo debe regenerar la suya (Opus A1); (f) riesgo al fusionar la carga en lote: todo ítem `fatal` de una inspección con equipo abre un paro de equipo y avisa (T3-10), sin mitigar.

## 2. Tabla por grupo

### INC — Incidentes y coordinación

| ID | Severidad | Estado | Evidencia | Nota |
|---|---|---|---|---|
| INC-01 | Crítico | Resuelto | `57705ee02 + d89c8bfca` · `components/prevention/emergency-call-card.tsx` | Tarjeta de emergencia en reporte y ficha. El botón «Llamar a Prevención» depende de cargar el teléfono en Departamento (3efae779c). |
| INC-02 | Crítico | Resuelto | `57705ee02 + d89c8bfca` · `lib/prevention/incidents.ts` | Criterios de grave sin lesión; «No lo sé» avisa a Prevención de la faena (C1 H5). |
| INC-03 | Crítico | Resuelto | `57705ee02 + d89c8bfca` · `app/(public)/prevencion/incidentes/re20-offline/offline-shell.tsx` | Pantalla sin conexión con llamadas y «Guardar no reemplaza el aviso»; el aviso declarado nace pendiente y bloquea cierre hasta completar quién recibió y folio (C1 H2). |
| INC-04 | Mayor | Resuelto | `57705ee02` · `lib/services/prevention-incidents.ts` | Hora declarada no anterior al conocimiento (C1 H6). |
| INC-05 | Mayor | Parcial | `4e7899271` · `lib/services/prevention-incidents.ts` | Sexo y vínculo al padrón hechos; cargo congelado (0419). Falta antigüedad (workers sin fecha de ingreso) y el cierre no bloquea sin sexo: sólo pendiente visible. |
| INC-06 | Menor | Resuelto | `57705ee02 + d89c8bfca` · `lib/services/prevention-incidents.ts` | Trayecto fuera de suspensión y avisos; la UI del reporte se corrigió en C1 H12. |
| INC-07 | Mayor | Resuelto | `608f5a2bb` · `lib/services/prevention-occupational-health.ts` | Etapa DIEP sin guardar diagnóstico; datos nominativos sólo con hygiene:assess o health:manage_surveillance (C7). |
| INC-08 | Mayor | Resuelto | `459d3fefc` · `lib/__tests__/normative-references.test.ts` |  |
| INC-09 | Mayor | Resuelto | `b08bd90c4` · `lib/services/prevention-legal-folder-export.ts` |  |
| INC-10 | Mayor | Resuelto | `57705ee02 + d89c8bfca` · `app/(public)/prevencion/incidentes/re20-offline/offline-shell.tsx` | C1 H1: sólo se muestran borradores de la sesión verificada; sin red, marca de hasta 12 h; sin marca, sólo conteo. |
| INC-11 | Mayor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| INC-12 | Menor | Resuelto | `57705ee02` · `lib/prevention/incidents.ts` | Etiquetas por notificationLaneLabel, también en Excel. |
| INC-13 | Menor | Resuelto | `d4d9608e0` · `lib/services/prevention-reserved-cases.ts` |  |
| INC-14 | Menor | Resuelto | `57705ee02` · `lib/services/prevention-incidents.ts` |  |
| INC-22 | Mayor | Resuelto | `57705ee02` · `lib/services/prevention-incidents.ts` |  |
| INC-23 | Mayor | Resuelto | `57705ee02` · `lib/services/prevention-incidents.ts` |  |
| INC-15 | Menor | Resuelto | `57705ee02` · `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx` |  |
| INC-16 | Menor | Resuelto | `57705ee02` · `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx` |  |
| INC-17 | Menor | Resuelto | `57705ee02` · `lib/services/prevention-incidents.ts` |  |
| INC-18 | Menor | Parcial | `57705ee02` · `app/(app)/prevencion/incidentes/[id]/re20/shell-parts.tsx` | «Plazo crítico» usa hasOverdueNotice; «Siguiente paso» sigue con el plazo interno del RE-20. Quedó sin decidir si se unifica. |
| INC-19 | Observación | Resuelto | `459d3fefc + d89c8bfca` · `app/(print)/prevencion/incidentes/[id]/re20/print/document.tsx` | «No aplica» vs «Sin información» (C1 H8). |
| INC-20 | Observación | Parcial | `b08bd90c4` · `lib/services/prevention-external-engagements.ts` | Sin adjunto del acta de fiscalización (evidencia legal queda como doc:<id> en texto). |
| INC-24 | Observación | Resuelto | `57705ee02 + d89c8bfca` · `app/(app)/prevencion/incidentes/[id]/re20/quality-reviewers-action.ts` | Revisores respetan el alcance por faena (C1 H4). |
| INC-25 | Observación | Parcial | `57705ee02 + d89c8bfca` · `lib/services/prevention-incidents.ts` | El folio EV sale de una secuencia: una carrera de envíos simultáneos aún puede quemar folios. Sin huecos exigiría una tabla contador (T0-H10). |
| INC-21 | Observación | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |

### PER — Personas: información, capacitación y EPP

| ID | Severidad | Estado | Evidencia | Nota |
|---|---|---|---|---|
| PER-01 | Crítico | Resuelto | `753efd9df + d2bf65f4e` · `lib/services/prevention-risk-information.ts` | Registro por persona y puesto con contenido congelado y huella de la MIPER. |
| PER-02 | Crítico | Resuelto | `753efd9df + d2bf65f4e + 11989c4e7` · `components/prevention/signature-capture.tsx` | Firma en pantalla o impreso; IP truncada, agente y firma de un solo uso (0420). |
| PER-03 | Crítico | Resuelto | `f5ce56622 + d2bf65f4e` · `lib/prevention/courses.ts` | Curso previo del OAL válido sólo desde 2025-02-01 y 480 min o más; ventana de 3 meses no aplica a ciclos anteriores al 01-11-2026 («Verificar con Prevención»); temas de la Res. Ex. 1.117/2026 rotulados «Verificar». |
| PER-04 | Mayor | Resuelto | `f5ce56622 + d2bf65f4e` · `lib/services/prevention-courses.ts` | «Marcar hecha» con nómina, facilitador y duración; compensación en caídas a medias vía cron (T1-8). |
| PER-05 | Mayor | Resuelto | `753efd9df + d2bf65f4e` · `lib/services/prevention-risk-information.ts` | «Entregada después del inicio» sólo para ingreso, traslado y reactivación (T1-4); pendientes auditados (T1-5). |
| PER-06 | Mayor | Resuelto | `459d3fefc` · `lib/__tests__/normative-references.test.ts` |  |
| PER-07 | Mayor | Resuelto | `753efd9df + d2bf65f4e` · `lib/services/prevention-risk-information-triggers.ts` | Acreditación de la N°15 con estado y reintento en el cron; el acta v02 liga el registro (T1-2, T1-3). El registro queda pendiente: no se fabrica la firma de quien informa. |
| PER-08 | Mayor | Resuelto | `726415188` · `lib/prevention/epp.ts` | Requisito por cargo con alias; alcance de faena para declararlo (FR-12, FR-13). |
| PER-09 | Mayor | Resuelto | `726415188 + c84ebf85b` · `lib/services/deliveries-worker-stock.ts` | Marca, modelo, certificación y firma (sólo si hay un EPP). Carga inicial sin tope de 90 días y sin mover stock (T2-A3). |
| PER-10 | Mayor | Parcial | `726415188` · `lib/prevention/epp.ts` | Capacitación por persona hecha; sigue pendiente el acta y el texto de la N°63 / CAP-03 por faena con el criterio nuevo (sesiones epp_art13 ≥ 60 min). |
| PER-11 | Mayor | Parcial | `726415188` · `lib/services/prevention-worker-folder.ts` | Ficha preventiva por persona; parcial en el acta y la N°63. |
| PER-12 | Mayor | Parcial | `726415188` · `lib/services/prevention-worker-folder.ts` | Carpeta por trabajador hecha; exámenes y documentos de ingreso no tienen fuente de datos. |
| PER-13 | Mayor | Resuelto | `753efd9df` · `lib/services/prevention-risk-information.ts` |  |
| PER-14 | Menor | Resuelto | `753efd9df` · `lib/services/prevention-risk-information.ts` |  |
| PER-15 | Observación | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| PER-16 | Observación | Resuelto | `c6a7cf2b7` · `components/prevention/who-can-approve.tsx` |  |
| PER-17 | Menor | Parcial | `f5ce56622` · `app/(app)/prevencion/capacitacion/page.tsx` | Falta el filtro por tipo (curso/campaña) y la agrupación de charlas; el filtro itemType no se agregó. |
| PER-18 | Menor | Resuelto | `f5ce56622` · `lib/services/prevention-courses.ts` |  |
| PER-19 | Menor | Resuelto | `f5ce56622` · `lib/services/prevention-courses.ts` |  |
| PER-20 | Menor | Resuelto | `726415188` · `lib/prevention/epp.ts` |  |
| PER-21 | Menor | Resuelto | `726415188` · `lib/prevention/epp.ts` |  |
| PER-22 | Menor | Resuelto | `753efd9df` · `lib/services/prevention-risk-information.ts` |  |
| PER-23 | Menor | Resuelto | `753efd9df` · `lib/services/prevention-risk-information.ts` |  |
| PER-24 | Observación | Resuelto | `753efd9df` · `lib/services/prevention-risk-information.ts` |  |
| PER-25 | Observación | No se implementa | — | Plan: no es defecto (avisos de automatización). |
| PER-26 | Observación | No se implementa | — | Plan: observación positiva. |

### RIE — MIPER, mapa y emergencias

| ID | Severidad | Estado | Evidencia | Nota |
|---|---|---|---|---|
| RIE-01 | Crítico | Resuelto | `3258dc9eb + e29f1e499` · `app/(app)/prevencion/miper/[id]/resumen-panel.tsx` | «Datos completos» y tarjeta de cobertura (puestos, factores art. 7, riesgos de Chome, accidentes del período). Fila de jerarquía e indicadores de género en el Inicio no se hicieron. |
| RIE-02 | Mayor | Resuelto | `e29f1e499` · `lib/services/miper/coverage.ts` | Vista por puesto; mapeo por nombre automático (heurística). |
| RIE-03 | Mayor | Resuelto | `3258dc9eb` · `lib/prevention/miper/critical-control.ts` | requiresProgramLink: Intolerable siempre e Importante si no está controlado; sólo borradores y versiones nuevas. |
| RIE-04 | Mayor | Resuelto | `cfaabdc43` · `lib/prevention/miper/entry-extras.ts` |  |
| RIE-05 | Mayor | Parcial | `cfaabdc43` · `lib/prevention/miper/entry-extras.ts` | Cita de la Res. Ex. E668/2025 en Excel y ficha. El «código ISP del riesgo» y el tipo (seguridad/higiénico/emergencia) no existen en el modelo. |
| RIE-06 | Mayor | Parcial | `cfaabdc43` · `lib/prevention/miper/entry-extras.ts` | Grupos sensibles y medida diferenciada hechos; indicadores de género en el Inicio no. |
| RIE-07 | Mayor | Resuelto | `e29f1e499 + 0419` · `lib/services/miper/coverage.ts` | Calor y UV exigidos siempre; sin «no aplica» declarable. |
| RIE-08 | Menor | Parcial | `47c075045` · `lib/services/miper/diffusion.ts` | Difusión y entrega al CPHS ligadas a la versión sellada (por marca en extraMetadata). Falta el PDF por puesto y la alerta en el Inicio. |
| RIE-09 | Menor | Resuelto | `e29f1e499` · `lib/services/miper/coverage.ts` |  |
| RIE-10 | Mayor | Resuelto | `3d9b54346` · `lib/services/prevention-risk-map.ts` |  |
| RIE-11 | Menor | Resuelto | `3d9b54346 + 28e337d73` · `lib/services/prevention-risk-map.ts` | Confirmar «al día» registra la cobertura pero no se bloquea por riesgos críticos sin ubicar (hay riesgos sin lugar físico); avisa cuántos faltan. |
| RIE-12 | Mayor | Resuelto | `8d378f89c` · `lib/services/prevention-emergency.ts` | 7 escenarios mínimos; plazos internos de 10 y 7 días [BP]. |
| RIE-13 | Menor | Resuelto | `8d378f89c` · `lib/services/prevention-imminent-risk.ts` |  |
| RIE-14 | Menor | Resuelto | `8d378f89c` · `lib/services/prevention-imminent-risk.ts` |  |
| RIE-15 | Mayor | Resuelto | `8d378f89c + 23f4c4e67` · `lib/services/prevention-imminent-risk.ts` | Rechaza equipo de otra faena (T3-13). |
| RIE-16 | Mayor | Resuelto | `608f5a2bb + a82107403` · `lib/services/prevention-heat.ts` | Temporada del 1-nov al 31-mar rotulada «Verificar». |
| RIE-17 | Mayor | Parcial | `ea537d9be + 28e337d73` · `lib/services/prevention-substances.ts` | Catálogo, HDS y lodos con alcance por faena (C4). Sin módulo de residuos (DS 148), sin control del vehículo de transporte y sin recordatorio proactivo de vencimientos. |
| RIE-18 | Mayor | Resuelto | `608f5a2bb` · `lib/prevention/hygiene.ts` | Nivel de acción por agente; PREXOR rotulado «Verificar». |
| RIE-19 | Mayor | Resuelto | `608f5a2bb + a82107403` · `lib/services/prevention-occupational-health.ts` | Traslado exige solicitud de la misma persona y faena (T3-14). |
| RIE-20 | Menor | Fuera del código | `608f5a2bb` · `lib/prevention/minsal-protocols.ts` | Las citas siguen «No verificado» (PLANESI, UV, TMERT, DS 3, citostáticos): rotuladas en la app; la verificación es de Prevención. |
| RIE-21 | Menor | Resuelto | `cfaabdc43` · `lib/prevention/miper/entry-extras.ts` |  |
| RIE-22 | Menor | Resuelto | `459d3fefc` · `lib/__tests__/normative-references.test.ts` |  |
| RIE-23 | Menor | Resuelto | `e4c4150d2` · `lib/prevention/emergency-threats.ts` | Organismo administrador desde el perfil de la empresa. |
| RIE-24 | Observación | Parcial | `cfaabdc43` · `lib/prevention/miper/entry-extras.ts` | Sin archivo: no hay ruta de subida para la verificación de un control. |
| RIE-25 | Observación | Parcial | `cfaabdc43` · `lib/prevention/miper/completeness.ts` | Avisa lo que falta; no trae representante ni administrador de contrato del membrete del RE-04 (FR-01). |
| RIE-26 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| RIE-27 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| RIE-28 | Menor | Resuelto | `608f5a2bb` · `lib/prevention/glossary.ts` | Glosas listas; el encabezado del N°45 queda sin glosa. |
| RIE-29 | Menor | Resuelto | `608f5a2bb` · `lib/services/prevention-heat.ts` |  |
| RIE-30 | Observación | Resuelto | `8d378f89c` · `lib/services/prevention-imminent-risk.ts` |  |
| RIE-31 | Observación | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| RIE-32 | Observación | Resuelto | `3d9b54346` · `lib/services/prevention-risk-map.ts` |  |
| RIE-33 | Observación | Fuera del código | — | Sin línea en el plan: efecto de la siembra de datos (matriz «Faena Sur v1» en Cabrero), no del código. |

### PRG — Programa preventivo

| ID | Severidad | Estado | Evidencia | Nota |
|---|---|---|---|---|
| PRG-01 | Crítico | Resuelto | `02084e696` · `lib/services/pdtp/lifecycle.ts` | Compuerta al enviar y al activar. Defecto residual T1-9: los errores de envío y activación (lifecycle.ts:371 y :515) aún nombran faenas fuera del alcance; los bloqueos de cobertura de la ficha ya van por conteo (C6). Al activar el PDTP 2026 en prod, la compuerta lo frena si faltan vínculos. |
| PRG-02 | Crítico | Resuelto | `02084e696 + 11989c4e7 + a5990d1f0` · `lib/prevention/pdtp/legal-representative.ts` | Sólo texto: Legal y RRHH declara actuar como representante legal; declaración recompuesta en el servidor (T1-10); huella de programas firmados intacta (T1-1). Falta confirmar que Legal y RRHH tiene poder. |
| PRG-03 | Mayor | Resuelto | `02084e696 + a5990d1f0` · `lib/prevention/pdtp/minimum-content.ts` | Detección por N° del catálogo 2026; el curso del art. 16 queda en «Verificar» (T1-7). |
| PRG-04 | Mayor | Resuelto | `47c075045` · `lib/services/miper/diffusion.ts` |  |
| PRG-05 | Mayor | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` |  |
| PRG-06 | Mayor | Resuelto | `ae0fbcd0d + a5990d1f0` · `lib/services/pdtp/period-closure-distribution.ts` | Entrega al CPHS sólo con firma del experto (M2). Una faena con Delegado no registra entrega. |
| PRG-07 | Mayor | Resuelto | `02084e696` · `lib/services/pdtp/miper-coverage.ts` |  |
| PRG-08 | Mayor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| PRG-09 | Mayor | Resuelto | `d4d9608e0 + c84ebf85b` · `lib/services/prevention-alcotest.ts` | Decisión: un control rechazado cuenta como ejecución del control del PDTP (T2-M1). |
| PRG-10 | Mayor | Resuelto | `3258dc9eb` · `lib/prevention/miper/critical-control.ts` |  |
| PRG-11 | Mayor | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` |  |
| PRG-12 | Mayor | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` |  |
| PRG-13 | Menor | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` |  |
| PRG-14 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| PRG-15 | Menor | Resuelto | `b08bd90c4` · `lib/services/prevention-legal-folder-export.ts` |  |
| PRG-16 | Menor | Parcial | `02084e696` · `app/(app)/prevencion/pdtp/nuevo` | Muestra la MIPER vigente por faena; sin elección de faenas en el alta y no corrige el año sugerido. |
| PRG-17 | Menor | Parcial | `ae0fbcd0d` · `lib/services/pdtp/index.ts` | Sólo la línea contador; las cifras internas no cambiaron. |
| PRG-18 | Observación | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` |  |
| PRG-19 | Menor | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` |  |
| PRG-20 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| PRG-21 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| PRG-22 | Menor | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` | No verificado en pantalla móvil. |
| PRG-23 | Menor | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` |  |
| PRG-24 | Observación | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| PRG-26 | Menor | Resuelto | `ae0fbcd0d` · `lib/services/pdtp/annual-evaluation.ts` |  |
| PRG-27 | Observación | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| PRG-25 | Observación | Resuelto | `e4c4150d2` · `lib/prevention/cphs-organization.ts` | Umbral del CPHS alineado a «más de 25». |

### GOB — Gobierno, documentos y registros

| ID | Severidad | Estado | Evidencia | Nota |
|---|---|---|---|---|
| GOB-01 | Crítico | Resuelto | `bd8cec842 + a5990d1f0` · `lib/prevention/riohs.ts` | Secciones 2 i) y j) y art. 154 CT; alcohol y drogas «recomendado»; página/capítulo por ítem con Field (C6 H13). Los RIOHS ya publicados no se tocan. |
| GOB-02 | Mayor | Resuelto | `b5f69350e` · `lib/services/prevention-riohs-filings.ts` |  |
| GOB-03 | Mayor | Resuelto | `b5f69350e` · `lib/services/prevention-riohs-filings.ts` |  |
| GOB-04 | Mayor | Parcial | `e4c4150d2` · `lib/services/prevention-department.ts` | Experto, categoría y perfil hechos. Falta la tabla «Informes del experto» (12 mensuales y 1 anual); art. 55 rotulado «Verificar». |
| GOB-05 | Mayor | Resuelto | `b08bd90c4` · `lib/services/prevention-legal-folder-export.ts` |  |
| GOB-06 | Mayor | Parcial | `4e7899271` · `lib/services/prevention-incidents.ts` | Registro del art. 73 con sexo en Excel. Sin tasas por sexo: faltan dotación y horas por sexo; la hoja no aplica el umbral de grupo pequeño (art. 75). |
| GOB-07 | Mayor | Resuelto | `d4d9608e0 + c84ebf85b` · `lib/services/prevention-reserved-cases.ts` | Casos reservados con plazos y difusión de canales. Auditoría sin identificar al denunciante (T2-A1), «Asumir caso» y retirar del caso (A2, M3). «view» e «investigate» sin grant por defecto: asignarlos a mano en prod. 3 días rotulado «Verificar». |
| GOB-08 | Mayor | Resuelto | `459d3fefc` · `lib/__tests__/normative-references.test.ts` |  |
| GOB-09 | Mayor | Resuelto | `47c075045` · `lib/services/prevention-cphs-deliveries.ts` | Entrega de documentación al CPHS desde Distribución. |
| GOB-10 | Menor | Resuelto | `a80df70b2` · `lib/prevention/cphs-election.ts` |  |
| GOB-11 | Menor | Resuelto | `b5f69350e` · `lib/services/prevention-riohs-filings.ts` |  |
| GOB-12 | Menor | Resuelto | `b08bd90c4` · `lib/services/prevention-legal-folder-export.ts` |  |
| GOB-13 | Menor | Parcial | `b08bd90c4` · `lib/services/prevention-legal-folder-export.ts` | Sin catálogo base de requisitos por artículo; evidencia legal queda como doc:<id>. |
| GOB-14 | Menor | Resuelto | `b08bd90c4` · `lib/services/prevention-legal-folder-export.ts` |  |
| GOB-15 | Menor | Resuelto | `c6a7cf2b7` · `components/prevention/who-can-approve.tsx` |  |
| GOB-16 | Menor | Resuelto | `c6a7cf2b7` · `components/prevention/who-can-approve.tsx` |  |
| GOB-17 | Observación | No se implementa | — | Plan: la skill no cubre protección de datos; queda como pregunta para Legal. |
| GOB-24 | Mayor | Resuelto | `459d3fefc + a5990d1f0` · `lib/services/prevention-documents/taxonomy.ts` | Acuse del PTS por migración; sin distribución sale como crítico en Regularización (baja a «alto» antes del 2026-12-10; ajustar la fecha al día real de la 0416). |
| GOB-25 | Mayor | Resuelto | `47c075045` · `lib/services/miper/diffusion.ts` |  |
| GOB-26 | Mayor | Parcial | `47c075045` · `lib/prevention/document-sections.ts` | Las 8 secciones del PTS avisan, no bloquean. «Equipo o máquina» ligado a la flota no se hizo. |
| GOB-18 | Menor | Resuelto | `c6a7cf2b7` · `components/prevention/who-can-approve.tsx` |  |
| GOB-19 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| GOB-20 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| GOB-21 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| GOB-22 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| GOB-23 | Observación | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |

### CTL — Inspecciones, permisos y CPHS

| ID | Severidad | Estado | Evidencia | Nota |
|---|---|---|---|---|
| CTL-01 | Crítico | Resuelto | `ffe8b6fcd + 28e337d73` · `lib/services/prevention-lifting.ts` | Plan de izaje, accesorios y compuerta (exige accesorio vigente y grúa certificada con dato); editable también con permiso suspendido. Carrera de milisegundos sin test (FOR UPDATE, T3-4). |
| CTL-02 | Mayor | Resuelto | `afbaee6b3 + 23f4c4e67` · `lib/services/prevention-equipment-holds.ts` | Quien abrió el paro no lo libera; sin OT cerrada exige a otra persona; liberación auditada (C3). Duda: con una sola persona con review en la faena, si ella abrió el paro necesita a otra. |
| CTL-03 | Mayor | Resuelto | `afbaee6b3` · `lib/sst/definitions/index.ts` | Chequeo preuso; las plantillas hay que importarlas y aprobarlas con el flujo normal tras el deploy. |
| CTL-04 | Mayor | Resuelto | `bd8cec842 + a5990d1f0` · `lib/prevention/cphs-certification.ts` | Sin dato de sexo: «Verificar» y no abre CAPA (C6 H9); alcance del art. 29 rotulado. |
| CTL-05 | Mayor | Resuelto | `a80df70b2` · `lib/prevention/cphs-election.ts` |  |
| CTL-06 | Mayor | Parcial | `a80df70b2` · `lib/prevention/cphs-election.ts` | Elección registrada; sin asistente completo de constitución. |
| CTL-07 | Mayor | Resuelto | `a80df70b2` · `lib/services/prevention-cphs.ts` | Curso de orientación con evidencia; cuenta 6 meses desde «electo el». |
| CTL-08 | Menor | Resuelto | `a80df70b2` · `lib/prevention/cphs-election.ts` |  |
| CTL-09 | Mayor | Parcial | `a80df70b2` · `app/(print)/prevencion/cphs` | Acta imprimible y acuerdos consultables; el acta no es obligatoria para el cierre. |
| CTL-10 | Mayor | Resuelto | `a80df70b2 + 47c075045` · `lib/services/prevention-cphs-deliveries.ts` |  |
| CTL-11 | Mayor | Parcial | `a80df70b2` · `lib/prevention/cphs.ts` | Funciones del art. 47 visibles pero «Verificar»; el incidente no registra el pronunciamiento del CPHS. |
| CTL-12 | Mayor | Resuelto | `459d3fefc + 11989c4e7` · `lib/prevention/cphs-program.ts` | La migración ya no toca sesiones anteriores al 2025-02-01 (Opus B4). |
| CTL-13 | Mayor | Resuelto | `459d3fefc` · `lib/sst/definitions/index.ts` | Textos corregidos; las plantillas ya aprobadas requieren correr scripts/republish-normative-inspection-templates.ts tras el deploy. |
| CTL-14 | Mayor | Resuelto | `4010e5e7a` · `lib/services/prevention-permits.ts` |  |
| CTL-15 | Mayor | Resuelto | `4010e5e7a + 28e337d73` · `lib/services/prevention-permits.ts` | Tipos de Chome por servicio; categoría y controles editables con auditoría y backfill por nombre (0420). |
| CTL-16 | Menor | Resuelto | `4010e5e7a` · `app/(print)/prevencion/permisos/[permitId]/print/page.tsx` | Impreso con QR; el PDF queda en «imprimir del navegador». |
| CTL-17 | Observación | Resuelto | `4010e5e7a` · `lib/services/prevention-permits.ts` |  |
| CTL-18 | Menor | Resuelto | `459d3fefc` · `lib/__tests__/normative-references.test.ts` |  |
| CTL-19 | Observación | Resuelto | `bd8cec842` · `lib/prevention/riohs.ts` |  |
| CTL-20 | Menor | Resuelto | `afbaee6b3` · `lib/services/prevention-equipment-holds.ts` |  |
| CTL-21 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| CTL-22 | Menor | Resuelto | `adf6daef4` · `lib/prevention/glossary.ts` |  |
| CTL-23 | Menor | Resuelto | `bd8cec842` · `lib/prevention/riohs.ts` |  |
| CTL-24 | Menor | Parcial | `4010e5e7a` · `app/(app)/prevencion/permisos` | Sin RowActions en móvil ni «Detener trabajo». |
| CTL-25 | Menor | Resuelto | `afbaee6b3` · `lib/services/prevention-equipment-holds.ts` |  |
| CTL-26 | Menor | Resuelto | `bd8cec842` · `lib/prevention/riohs.ts` |  |
| CTL-27 | Observación | Resuelto | `4010e5e7a` · `lib/prevention/glossary.ts` |  |
| CTL-28 | Observación | Resuelto | `bd8cec842` · `lib/prevention/cphs.ts` | «Fuero (verificar)». |

Commits por línea: 0-A/0-B 57705ee02, 0-C 459d3fefc, 0-D 3258dc9eb, 0-E bd8cec842, 0-F adf6daef4, 0-G c6a7cf2b7, 1-A 753efd9df, 1-B f5ce56622, 1-C e29f1e499, 1-D 02084e696, 1-E b5f69350e, 2-A d4d9608e0, 2-B a80df70b2, 2-C e4c4150d2, 2-D ae0fbcd0d, 2-E 47c075045, 2-F 4e7899271, 2-G 726415188, 2-H b08bd90c4, 2-I cfaabdc43, 3-A ffe8b6fcd, 3-B 4010e5e7a, 3-C afbaee6b3, 3-D 608f5a2bb, 3-E ea537d9be, 3-F 8d378f89c, 3-G 3d9b54346. Correcciones: 11989c4e7 (0420 y huella), d510bcaea (guardas), C1 d89c8bfca, C2 c84ebf85b, C3 23f4c4e67, C4 28e337d73, C5 d2bf65f4e, C6 a5990d1f0, C7 a82107403, 3efae779c (teléfono de Prevención). Un solo commit en «Evidencia» es el de la línea; con «+» es línea más corrección. Para los menores y observaciones sin nota, el estado sale de que la línea terminó y su revisión no marcó el ítem; no se abrió cada pantalla.

## 3. Fricciones de siembra (FR-xx)

| FR | Hallazgo asociado | Estado | Nota |
|---|---|---|---|
| FR-01 | RIE-25 | Parcial | Avisa lo que falta antes de enviar; no trae representante ni administrador de contrato del membrete del RE-04. |
| FR-02 | — | Pendiente | Sin hallazgo propio ni línea del plan: devolver con observaciones sigue exigiendo observaciones abiertas y reenviar repite la ronda técnica. |
| FR-03 | PRG-12 / GOB-15 (segregación) | Parcial | `WhoCanApprove` dice quién sigue en ejecuciones, indicadores, revisión de calidad y plan de emergencia; el flujo de aprobación de la MIPER no cambió. |
| FR-04 | RIE-03, PRG-01 | Resuelto | La MIPER exige programa a Intolerables e Importantes no controlados y el PDTP verifica la cobertura. Las ocurrencias del plan de medidas con matriz en borrador no cambiaron. |
| FR-05 | — | Pendiente | Sin línea en el plan: «Se hizo» sigue pidiendo evidencia en un paso aparte. |
| FR-06 | — | Pendiente | Sin línea en el plan: toda ejecución del PDTP sigue exigiendo archivo. |
| FR-07 | PRG-13 | Resuelto | Los bloqueos del cierre mensual se listan antes de pulsar (2-D). |
| FR-08 | PRG-12 | Resuelto | `WhoCanApprove` en la cola de ejecuciones (0-G). Sigue haciendo falta un segundo usuario con `prevention:pdtp:approve`. |
| FR-09 | PRG-11 / PRG-01 | Fuera del código | Prevención debe asignar ejecutores a las 53 actividades y activar el PDTP 2026 en prod antes del deploy de 1-D, o la compuerta nueva lo frenará. |
| FR-10 | PRG-11 | Pendiente | Sin línea en el plan: cargar la planilla en el programa activo sigue fallando. |
| FR-11 | PER-09 | Resuelto | Aviso al entregar un producto EPP sin familia (2-G, `epp-delivery-advisories.ts`). |
| FR-12 | PER-08 | Resuelto | Requisito por cargo con alias en vez de texto exacto. |
| FR-13 | PER-08 | Resuelto | Un prevencionista de faena puede declarar el requisito de su faena. |
| FR-14 | PER-09 | Resuelto | Carga inicial de entregas sin tope de 90 días y sin mover stock (C2). |
| FR-15 | GOB-15 | Resuelto | `WhoCanApprove` en indicadores; el mes sigue necesitando una segunda persona. |
| FR-16 | PER-03, PER-04 | Resuelto | «Marcar hecha» pide archivo, relator y asistentes en el mismo formulario. |
| FR-17 | GOB-10 | Resuelto | Delegado con acta de asamblea y tope de 2 años (2-B). |
| FR-18 | RIE-11 | Resuelto | Aviso sin MIPER vigente y desfase del mapa (3-G). |
| FR-19 | CTL-18 | Resuelto | Atajo «Aprobar plantillas base». Las plantillas nuevas se importan y aprueban tras el deploy. |
| FR-20 | RIE-31, RIE-30 | Resuelto | Estado vacío útil; `WhoCanApprove` en el plan de emergencia (la ficha del plan no se verificó). |
| FR-21 | CTL-26 | Resuelto | Meses anteriores a la aprobación como «Anterior a la aprobación». |
| FR-22 | PER-16 | Resuelto | El PPA respeta la fecha informada. |
| FR-23 | INC-23 | Resuelto | La suspensión registra hora y responsable. |
| FR-24 | INC-04, INC-22 | Resuelto | Aviso ya hecho por teléfono con hora, medio, quién avisó y quién recibió. |
| FR-25 | INC-02 | Pendiente | Sin línea en el plan: el grave sigue exigiendo medidas inmediatas de 10 o más caracteres. |
| FR-26 | INC-05 | Resuelto | La conversión del buzón admite personas con sexo (2-F). |
| FR-27 | INC-24 | Resuelto | `WhoCanApprove` en la revisión de calidad del RE-20. |
| FR-28 | INC-23 | Resuelto | Se mantiene por diseño: el reinicio exige investigación, CAPA y autorización del fiscalizador; ahora con fecha visible. |
| FR-29 | INC-11 | Resuelto | Un id de CAPA repetido da un mensaje claro (0-F). |
| FR-30 | INC-25 | Parcial | El folio sale de una secuencia dentro de la transacción; una carrera aún puede quemar folios. |

Totales FR: Parcial 3, Pendiente 5, Resuelto 21, Fuera del código 1. FR-02, FR-05, FR-06, FR-10 y FR-25 no estaban asignadas a una línea del plan; las asociaciones sin hallazgo propio en el anexo son mías.

## 4. Lo rotulado «Verificar con fuente oficial» en la app

| Tema | Dónde | ¿Se ve en la app? |
|---|---|---|
| Res. Ex. 1.117/2026 (temas y módulos del curso del art. 16) | `lib/prevention/courses.ts` (`ART16_TOPICS_NOTE`), mostrado en `capacitacion/course-register-dialog.tsx` | Visible |
| Ventana de 3 meses del art. 16 (ciclos anteriores al 01-11-2026) | `lib/prevention/courses.ts` (`VERIFY_WITH_PREVENTION_LABEL`), en `trabajador/[workerId]/_components/training-status-card.tsx` | Visible |
| Art. 29 DS 44, paridad de género del CPHS | `lib/prevention/cphs.ts` (`GENDER_PARITY_RULE`) y `cphs/[committeeId]/committee-lifecycle-dialogs.tsx`; sin dato de sexo la certificación dice «Verificar», no «Cumple» | Visible |
| Art. 47 DS 44, funciones del CPHS | `lib/prevention/cphs.ts` (`COMMITTEE_FUNCTIONS_BASIS`), en `cphs/[committeeId]/committee-functions.tsx`; sólo investigación y negligencia inexcusable respaldadas | Visible |
| 3 días de la derivación de Ley Karin: hábiles o corridos | `lib/prevention/karin.ts` (`KARIN_DERIVATION_VERIFY_NOTE`), en `casos-reservados/[id]/page.tsx` y `_components/case-steps.tsx`; se cuentan corridos | Visible |
| Nivel de acción de PREXOR (ruido) | `lib/prevention/hygiene.ts` (`PREXOR_ACTION_LEVEL_NOTE`) y la ayuda del campo «Nivel de acción» en `higiene/hygiene-dialogs.tsx` y `grupos/[groupId]/group-detail.tsx` | Visible |
| Res. Ex. 129/2025, símbolos del mapa de riesgos | `cgrd/mapa/risk-map-legend.tsx`: los símbolos por tipo de peligro no están cargados; el marcador distingue por color y forma | Visible |
| Feriado de los Pueblos Indígenas (Ley 21.357) | `lib/prevention/miper/business-days.ts` (`INDIGENOUS_PEOPLES_DAY`, tabla 2022 a 2032): el «Verificar contra el calendario oficial» está sólo en el comentario del código, no en pantalla. Gobierna los 15 días hábiles del registro del CPHS ante la DT | Sólo en código |
| Art. 55 DS 44, dedicación del experto según la tabla oficial | `lib/prevention/department.ts` (`ART_55_VERIFY_NOTICE`), en `departamento/page.tsx`; la cotización entre 0,85 % y 1,7 % también se rotula «Verificar» | Visible |
| Otros rotulados que dejaron las líneas (fuera de la lista pedida) | Temporada de calor del 1-nov al 31-mar; citas de PLANESI, UV, TMERT, DS 3 y citostáticos «No verificado»; periodicidad psicosocial; plazos internos [BP] (60 min de escalamiento, 15 días de EPP, 10 y 7 días de emergencias, 7 días «próximo a vencer») | Visible |

Nada de esto lo resuelve el código: lo confirma Prevención contra LeyChile, la Dirección del Trabajo o el organismo administrador.

## 5. Pasos de deploy y datos que condicionan el estado

- `ACK_REQUIREMENT_EFFECTIVE_AT` (2026-12-10): ajustar la fecha al día real de la 0416 (hallazgo H7).
- Migraciones 0416 a 0420 con el servicio `migrate`; la 0416 choca con la de `feat/reporte-equipos-carga-lote` (Opus A1).
- `db:sync-rbac` para los permisos nuevos (318 en total, 130 de Prevención). `prevention:reserved_case:view` e `investigate` no tienen grant por defecto: asignarlos a mano (p. ej. Legal y RRHH) o las denuncias quedan sin miembros.
- Cargar el perfil preventivo en «Departamento de Prevención» (organismo, cotización, representante legal, dotación y teléfono de Prevención).
- Importar y aprobar las plantillas `chequeo_rapido_preuso` y las 4 `preuso_*`, y correr `scripts/republish-normative-inspection-templates.ts` para las plantillas con «DS 40» ya aprobadas.
- Cargar los tipos de permiso de Chome («Cargar tipos de Chome») y distribuir los PTS vigentes a la dotación afectada.
- Prevención asigna ejecutores a las 53 actividades y activa el PDTP 2026 antes del deploy de 1-D (FR-09).
