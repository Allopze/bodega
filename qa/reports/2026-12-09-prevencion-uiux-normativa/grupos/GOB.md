> Anexo del informe [Prevención: lo que hay hoy y lo que debería haber](../README.md). Las capturas citadas por nombre están en `audit/screenshots/prevencion-2026-12-09/` (no versionado; ver §14 del informe) y las principales se copiaron a [evidencia/](../evidencia/).

> Nota del consolidado: el documento de la captura `desktop-prevencion-documentacion-detalle.png` es del tipo «PROC-LOTO – Procedimiento de bloqueo y etiquetado» del fixture, no del tipo «PTS» de la taxonomía. GOB-24 a GOB-26 se sostienen en la definición del tipo PTS en el código (`lib/services/prevention-documents/taxonomy.ts:218-228`), no en esa captura.

# GOB — Gobierno del sistema, registros y estadísticas

Corte normativo de la skill: 30-11-2026. Las cifras de las capturas salen de una siembra (ver advertencia del encargo): no se concluye sobre el nivel de cumplimiento de Chome, sólo sobre lo que la UI permite, muestra y explica. No se reproducen RUN ni nombres de personas de las capturas de privacidad.

## Pantallas revisadas
| Pantalla (ruta) | Capturas vistas | Qué es hoy (1 línea) |
|---|---|---|
| `/prevencion` (inicio) | desktop-prevencion, mobile-prevencion | Cola «Atención requerida» (PPA, ocurrencias del programa, inspecciones, CPHS sin sesionar) y lista de módulos; sin panel de cumplimiento legal. |
| `/prevencion/faenas` | desktop/mobile-prevencion-faenas | «Estructura preventiva»: por faena, dotación, órgano exigible (CPHS >25 / Delegado 10-25) y si está constituido. |
| `/prevencion/faenas/[worksiteId]` | desktop/mobile-…-faenas-detalle (Mininco), desktop-…-detalle-cabrero, modales «registrar ante la DT» y «designar delegado» | Ficha por faena: dotación (padrón vs declarada), CPHS con registro DT y programa, Delegado con alta y término. |
| `/prevencion/requisitos-legales` (+ `[id]`) | desktop/mobile-…-requisitos-legales, tabs Aplicabilidad y Brechas, modales «nuevo requisito» y «evaluar aplicabilidad», desktop/mobile-…-requisito-legal | Registro legal por artículo, aplicabilidad por faena con revisión segregada, evaluación de cumplimiento y brechas con CAPA. Con 1 requisito de ejemplo. |
| `/prevencion/documentacion` (+ `[id]`, papelera, regularizacion) | desktop/mobile-…-documentacion, -detalle (+ tabs Versiones y Distribución), -papelera, -regularizacion; modales subir documento, nueva carpeta, cambiar clasificación | Biblioteca de carpetas (numeradas 4_Contexto…10_Mejora) y archivos con versiones, distribución nominativa con acuse, tipos documentales (RIOHS, cartas DT/SEREMI, IRL-REG, EPP-REG), exporte de expediente y regularización de inconsistencias. |
| `/prevencion/indicadores` | desktop/mobile-…-indicadores, tabs Denominadores y Datos del sistema anterior | Tasas de accidentabilidad anual, frecuencia mensual y gravedad semestral (fórmula `ds44-art73-2026-v3`), denominadores (HH, dotación) con aprobación y cierre de período, conciliación con el sistema anterior, Excel. |
| `/prevencion/indicadores-material-ambiental` | desktop/mobile-…-material-ambiental, tabs Gráficos y Resumen por faena | Conteo mensual de incidentes peligrosos, daño material y daño ambiental, desde el registro de incidentes. |
| `/prevencion/privacidad` (+ auditoria, solicitudes, solicitudes/[id]) | desktop/mobile-…-privacidad, -solicitudes, -solicitud (detalle), -auditoria | Derechos del titular (acceso, rectificación, supresión, oposición, portabilidad, restricción) con plazos, y bitácora de accesos a datos sensibles (salud, casos reservados). |

Capturas: ninguna falló ni salió vacía. De los modales sólo vi los de requisitos legales, documentación (subir y clasificar) y faenas; el resto se infiere del código. Las capturas móviles de papelera, indicadores material-ambiental y auditoría no las abrí una por una.

## Matriz normativa: hoy vs debería
| Requisito | Fuente [etiqueta] | Hoy en la app (pantalla/evidencia) | Estado | Debería haber |
|---|---|---|---|---|
| CPHS en faena/empresa con más de 25 personas | Art. 23 DS 44 [LEY]; FUF 30 | `/prevencion/faenas`: umbral >25 correcto (`lib/prevention/cphs-organization.ts:36`), muestra «Exigen comité 1» y estado «Al día» | Cubre | Mantener. Ver GOB-10 para el plazo de registro ante la DT |
| Delegado de SST (10-25, sin CPHS): elegido en asamblea con acta, hasta 2 años, sin fuero | Art. 66 DS 44 [LEY]; FUF 39-40 | Se designa con fecha; el término es opcional (`prevention-cphs-organization.ts:51-54`); no hay acta de asamblea ni tope de 2 años | Parcial | Adjuntar acta de asamblea, exigir término ≤ 2 años, aviso «sin fuero» (GOB-10) |
| Departamento de Prevención con más de 100 personas, dirigido por experto inscrito en la SEREMI | Arts. 50-55 DS 44 [LEY] | No hay umbral de empresa ni registro del experto; «Prevencionista» es el texto más frecuente de `workers.prevencionista` (`worksite-profile.tsx:63`, FR-17) | No cubre | Ficha de estructura con experto (nombre, N° de inscripción SEREMI, categoría, horas) y alerta por dotación de empresa (GOB-04) |
| Categoría y dedicación del experto (art. 54-55) | Arts. 54-55 DS 44 [LEY] | Sin campos | No verificable | La tabla del art. 55 es una imagen: verificar en LeyChile antes de modelarla |
| Régimen simplificado hasta 25 personas (política, autoevaluación del OAL, matriz y programa con pauta) | Art. 64 DS 44 [LEY] | Oficina Central muestra «Sin órgano exigible por dotación»; nada dice qué sí se exige | No cubre | En filas sin órgano exigible, mostrar qué régimen aplica y qué debe existir (GOB-04) |
| Faena con contratistas (Chome como mandante): SGSST de faena, CPHS de faena | DS 76 arts. 7, 11, 14, 26 [LEY] | Cuenta sólo personas propias (`cphs-organization.ts:30-32`) | No verificable | Confirmar si Chome es mandante en alguna faena; si no, está bien |
| Transversal: identificación, código, versión, fecha; aprobación con nombre y firma; próxima revisión | Skill 7.0 [BP]; art. 8 [LEY] para el programa | Documentos con versión y «Subido por»; sin campos de elaboró/revisó/aprobó ni próxima revisión visibles en lista ni ficha | Parcial | Columnas código, versión, vigente hasta y estado en la lista; bloque «Elaboró/Revisó/Aprobó» en la ficha (GOB-13) |
| Registro de difusión o entrega (quién, cuándo, medio), electrónico y a disposición del fiscalizador | Art. 72 DS 44 [LEY]; FUF 60 | Pestaña Distribución con destinatario, fecha, estado «Acusado/Pendiente»; «Exportar expediente» en Excel | Parcial | Falta la constancia con medio y el formato de fiscalización (GOB-03, GOB-05) |
| RIOHS existe, al día, entregado gratis con constancia, ingresado en la web de la DT | Arts. 56-57 DS 44 [LEY]; FUF 49 | Tipo RIOHS con acuse nominativo y plazo de 30 días de entrega; la carta a DT/SEREMI es un documento más; `sentToDtOn` está en el modelo y ninguna pantalla lo usa (`riohs.ts:103`) | Parcial | Registro explícito de ingreso a la DT (fecha, folio) (GOB-02) |
| RIOHS remitido 30 días antes de regir; observaciones en 10 días corridos; revisión anual | Art. 57 DS 44 [LEY]; FUF 50-51 | El «30» de la app es plazo de entrega a la dotación, no la consulta previa (`taxonomy.ts:152`); vigencia de 12 meses sin flujo de revisión anual con CPHS y sindicatos | No cubre | Flujo de consulta previa con fechas y observaciones (GOB-02) |
| RIOHS: contenido mínimo del art. 58 (preámbulo, 2 a) a j), obligaciones, prohibiciones, sanciones) | Arts. 58-61 DS 44 [LEY] | Checklist de 12 capítulos; faltan 2.i) mecanismos de colaboración y reconocimiento y 2.j) protocolos de acoso/violencia; con los 12 marcados dice «100% declarado» y deja publicar (`riohs.ts:23-95`) | Parcial | Agregar los capítulos faltantes (GOB-01) |
| RIOHS (10 o más): art. 154 CT completo, N°12 protocolo de acoso; alcohol y drogas regulado en el reglamento | Arts. 153-154 CT [LEY]; Ord. DT 3032/047; Dictamen SUSESO 92064-2025 [LEY] | Sin ítem para ninguno | No cubre | Ítems «art. 154 N°12 CT» y «control de alcohol y drogas: drogas, procedimiento, consentimiento» (GOB-01) |
| Riesgos específicos de Chome en prohibiciones y obligaciones del RIOHS | Art. 60 N°8 [LEY]; detalle [BP] | Sin ítem | No cubre | Ítem [BP] «riesgos específicos (izaje, bloqueo, altura, conducción, sustancias, lodos)» (GOB-01) |
| Política de SST firmada por la dirección, fechada y difundida | Arts. 22 y 64 N°1 DS 44 [LEY]; FUF 1 | Tipo `POL` genérico con acuse; en el listado maestro la «Política del Sistema Integrado» no tiene tipo SST propio | Parcial | Tipo «Política de SST» con firma, fecha, revisión y difusión (GOB-12) |
| Registros: incidentes peligrosos; accidentes del trabajo, de trayecto y enfermedades profesionales con sexo; vigilancia de la salud | Art. 73 DS 44 [LEY]; FUF 46 | `/indicadores-material-ambiental` cuenta incidentes peligrosos; `/indicadores` no trae enfermedades profesionales, trayecto ni vigilancia | Parcial | Aclarar dónde viven estos registros y enlazarlos (GOB-06) |
| Tasas: accidentabilidad, frecuencia mensual y gravedad semestral | Art. 73 DS 44 [LEY]; FUF 46 | Las tres, con factor 1.000.000, HH y días de cargo (`safety-indicators-calc.ts`) | Cubre | Mantener |
| Registros diferenciados por sexo; protección de información sensible | Arts. 73-74 DS 44 [LEY] | Desagregación por sexo sólo en la tasa anual y sólo en pantalla; el Excel no tiene columna de sexo | Parcial | Sexo en frecuencia y gravedad y en el Excel (GOB-06) |
| Sin Departamento: tasa anual y registro de accidentes y enfermedades con sexo | Art. 75 DS 44 [LEY]; FUF 47 | Misma pantalla | Parcial | Ver GOB-06 |
| Informe mensual escrito del experto y anual de resultados; acceso de trabajadores y CPHS | Art. 52 N°15 DS 44 [LEY] | No existe pantalla ni registro | No cubre | Registro mensual/anual con adjunto (GOB-04) |
| Documentación preventiva entregada al CPHS | Art. 46 DS 44 [LEY]; FUF 37 | Un documento puede vincularse a un comité (`links.ts:249`); no hay registro de «entregado al CPHS» ni vista para sus miembros | Parcial | GOB-09 |
| Ley Karin: protocolo con medidas medibles; canales de denuncia informados semestralmente | Art. 211-A CT; DS 21/2024; art. 58 N°2 j) DS 44 [LEY] | El protocolo no está en el RIOHS (GOB-01); no hay registro de la difusión semestral | No cubre | GOB-07 |
| Ley Karin: investigación por escrito y reservada, 30 días, derivación a la IT en 3 días, remisión a la DT | Art. 211-C CT; art. 17 DS 21 [LEY] | Existe `prevention-reserved-cases.ts` (cifrado, categoría `ley_karin`) pero sólo como API; ninguna pantalla; sin plazos | No cubre | GOB-07 |
| Reserva de la información (denuncias, salud) y trazabilidad de accesos | Art. 73 inc. final DS 44; art. 211-C CT [LEY] | `/privacidad/auditoria` registra permitidos y denegados con propósito; la biblioteca bloquea cargar denuncias | Cubre | Mantener; ver GOB-18 |
| Carpeta de habilitación por empresa (mandante): certificado mutualidad con tasas, RIOHS, matriz, programa, registro de certificación de EPP, procedimientos, cronograma, contratos, listado del personal, registro de entrega del Reglamento Especial | Reglamento Especial Arauco v03, Anexo 3 [MANDANTE] | «Carpeta de requisitos legales (N°19)» con 5 tipos (RIOHS, cartas DT y SEREMI, IRL-REG, EPP-REG), sólo por la URL `?carpeta=requisitos-legales` del programa; ZIP de documentos seleccionados a mano | Parcial | GOB-05 |
| Carpeta por trabajador (capacitación, contrato, EPP, examen, licencia clase D, inducción) | Arauco v03 [MANDANTE] | No está en este grupo (ver PER) | No verificable | Referencia cruzada con PER |
| PTS: objetivo, alcance, responsables y riesgos de la MIPER de la tarea con controles jerárquicos | Arts. 9-10 DS 44 [LEY]; skill 7.6 | Tipo `PTS` (vigencia 24 meses) es un archivo con versión; el vínculo a otras entidades no admite MIPER ni riesgo (`prevention-documents/links.ts:25-41`); el PTS de ejemplo sólo se vincula a un plan de emergencia | No cubre | Vincular el PTS a las filas de la MIPER que controla (GOB-25) |
| PTS: entrega registrada como parte del art. 15 N°3, con acuse y evaluación de comprensión | Art. 15 inc. 3 N°3 DS 44 [LEY]; FUF 22 | `requiresAcknowledgment: false` (`taxonomy.ts:225`); la pestaña Distribución del PTS de ejemplo permite asignar y acusar a mano, sin prueba de comprensión | Parcial | Acuse por defecto y evaluación (GOB-24) |
| PTS: EPP, emergencias de la tarea, HDS y, en máquinas, manual del fabricante y programa de mantención | Arts. 10, 13, 15 N°2 y N°4 DS 44 [LEY]; FUF 12 | Sin campos estructurados: sólo el archivo y un texto libre | No cubre | Ficha de contenido del PTS (GOB-26) |

## Hallazgos (ordenados por severidad)

### GOB-01 · Crítico · El gate del RIOHS declara «100%» sin el protocolo de acoso/violencia, el art. 154 CT ni alcohol y drogas
- **Pantalla:** `/prevencion/documentacion/[id]` de un documento tipo RIOHS · captura: `desktop-prevencion-documentacion-detalle.png` (es un PTS, no muestra el checklist); el checklist sale del código.
- **Requisito:** Contenido mínimo del reglamento interno: art. 58 N°2 letras i) y j) (protocolos de prevención del acoso sexual, laboral y violencia con investigación y sanción), art. 154 N°12 CT, y control de alcohol y drogas regulado en el reglamento con sus requisitos — **Fuente:** Arts. 58, 59 N°10, 60 DS 44; arts. 153-154 CT; Ord. DT 3032/047; Dictamen SUSESO 92064-2025 [LEY]. El reglamento interno es la 3.ª materia más sancionada (skill 6.3).
- **Hoy:** `RIOHS_SECTIONS` tiene 12 capítulos (preámbulo, 2 a) a h), obligaciones, prohibiciones, sanciones) (`lib/prevention/riohs.ts:23-95`). Faltan 2 i) y 2 j). Con los 12 marcados la tarjeta muestra «100% declarado» y `publishDocumentVersion` deja publicar. Es una autodeclaración con casillas, sin vínculo al texto.
- **Debería:** Agregar a `RIOHS_SECTIONS` (`mandatory: true`): 2 i) «Mecanismos de colaboración y reconocimiento», 2 j) «Protocolos de prevención del acoso sexual, laboral y violencia, con procedimiento de investigación y sanción» (art. 58 N°2 j y art. 154 N°12 CT). Agregar ítems condicionales: «Control de alcohol y drogas: qué drogas, procedimiento, consentimiento, reserva» (se activa si hay DO-48) y [BP] «riesgos específicos de Chome» (art. 60 N°8). Reutilizar `RiohsChecklist`. Mientras no estén todos, el texto debe decir «contenido mínimo declarado», no «cumple». Pedir además el número de página o capítulo del archivo donde está cada ítem, para que el fiscalizador lo encuentre.
- **Cruce:** —

### GOB-02 · Mayor · No se registra el trámite del RIOHS ante la DT ni la consulta previa de 30 días y 10 días
- **Pantalla:** `/prevencion/documentacion/[id]` (RIOHS) y carpeta N°19 · captura: `desktop-prevencion-documentacion-modal-auto-subir-documento.png` (tipos disponibles)
- **Requisito:** Remitir el reglamento 30 días antes de que rija al CPHS o Delegado, sindicatos y personas trabajadoras; 10 días corridos para observaciones fundadas; incorporar las aceptadas; ingresarlo en la web de la DT; revisión anual con Departamento, CPHS/Delegado y sindicatos — **Fuente:** Arts. 56-57 DS 44 [LEY]; FUF 49, 50, 51.
- **Hoy:** El modelo define `sentToDtOn` y `sentToSeremiOn` (`lib/prevention/riohs.ts:103-104`) y ninguna pantalla los lee ni escribe. La constancia son dos tipos documentales («Carta conductora a la SEREMI» / «a la IT», `taxonomy.ts:156-180`) que se suben como archivo. El «30» configurado (`taxonomy.ts:152`) es el plazo para entregar la versión vigente a la dotación, no la consulta previa. No hay observaciones, fecha de remisión ni revisión anual como flujo.
- **Debería:** En la ficha del RIOHS, un bloque «Tramitación» con pasos y fechas: (1) remitido a CPHS/Delegado/sindicatos/personas trabajadoras (fecha, medio; muestra «rige desde» = remisión + 30 días); (2) observaciones recibidas (hasta 10 días corridos, con las aceptadas marcadas); (3) ingreso a la web de la DT (fecha, folio, adjunto de la carta); (4) próxima revisión anual con alerta a 30 días. Cambiar el rótulo «Entrega a la dotación (30 días)» para que no se confunda con el art. 57. Reutilizar `Card`, `DatePicker`, `useOperation`.
- **Cruce:** —

### GOB-03 · Mayor · La constancia de entrega del RIOHS acepta exenciones en lote con motivo libre y sin archivo
- **Pantalla:** `/prevencion/documentacion/[id]` · captura: `desktop-prevencion-documentacion-detalle-tab-distribucion.png`
- **Requisito:** El reglamento se entrega gratis a cada persona trabajadora, con constancia; el registro debe ser fidedigno y estar a disposición del fiscalizador — **Fuente:** Art. 56 y art. 72 DS 44 [LEY]; FUF 49 y 60.
- **Hoy:** «Eximir pendientes…» (`riohs-rollout-card.tsx:150-160`) cierra hasta 200 asignaciones con un motivo de texto («Entregado por Talana…») sin adjuntar la constancia. La exención cuenta como entrega cumplida. La pestaña Distribución muestra Estado y Fecha, pero no el medio ni quién entregó.
- **Debería:** Hacer la exención obligatoriamente adjuntable (archivo de constancia o referencia a la planilla firmada) y registrar «medio de entrega» (plataforma, papel firmado, correo). Distinguir en los contadores «Acusados» de «Exentos con constancia». Mantener el exporte «Exportar expediente» con las exenciones y su motivo. Un RIOHS «completo» con 100% exentos sin archivo debe verse como «no evidenciado», no como entrega cerrada.
- **Cruce:** —

### GOB-04 · Mayor · No hay registro del experto en prevención ni del Departamento de Prevención
- **Pantalla:** `/prevencion/faenas/[worksiteId]` · captura: `desktop-prevencion-faenas-detalle.png` («Prevencionista: Sin asignar — El más frecuente en la dotación»)
- **Requisito:** Con más de 100 personas, Departamento de Prevención dirigido por experto inscrito en la SEREMI, con categoría y dedicación según tabla; el experto informa por escrito cada mes el avance del programa y entrega un informe anual, con acceso de trabajadores y CPHS. Hasta 25: régimen simplificado — **Fuente:** Arts. 50-55, 64 DS 44 [LEY]; art. 52 N°15 [LEY]. La tabla del art. 55 es una imagen: «No verificado», comprobar en LeyChile.
- **Hoy:** «Prevencionista» sale de la moda del texto libre `workers.prevencionista` (`prevention-cphs-organization.ts:285-291`), sin inscripción SEREMI, categoría, horas ni organismo administrador (FR-17). Nada compara la dotación total de Chome con el umbral de 100. Oficina Central sólo dice «Sin órgano exigible por dotación», sin decir qué régimen corresponde. No existe el informe mensual ni el anual del experto.
- **Debería:** En la ficha de estructura de cada faena y en una ficha de empresa: «Experto en prevención» (persona, N° de inscripción SEREMI, categoría, horas semanales, fecha de contrato, organismo administrador, cotización adicional); alerta de empresa «más de 100 personas → Departamento»; y una tabla «Informes del experto» con 12 filas mensuales y 1 anual, con archivo adjunto y marca «entregado al CPHS». En filas sin órgano exigible, texto «Régimen simplificado (art. 64): política, autoevaluación del OAL, matriz y programa». Mutualidad y cotización siguen **Verificar**.
- **Cruce:** —

### GOB-05 · Mayor · La «carpeta para fiscalización o mandante» no se arma con un clic y sólo cubre cinco tipos
- **Pantalla:** `/prevencion/documentacion` (con `?carpeta=requisitos-legales`) · captura: `desktop-prevencion-documentacion.png` (la carpeta no aparece sin el parámetro; sólo hay 7 carpetas ISO)
- **Requisito:** Carpeta de habilitación por empresa para el mandante (certificado de la mutualidad con tasas de 12 meses, RIOHS, matriz de riesgos, programa, certificación de EPP, procedimientos relevantes, cronograma, contratos, listado del personal, registro de entrega del Reglamento Especial) y los registros a disposición del fiscalizador — **Fuente:** Reglamento Especial Arauco v03, Anexo 3 [MANDANTE]; art. 72 DS 44 y FUF 60 [LEY].
- **Hoy:** El panel «Carpeta de requisitos legales (N°19)» sólo se abre desde el programa preventivo (`documentacion/page.tsx:156-157`) y evalúa 5 tipos: RIOHS, carta a la IT, carta a la SEREMI, IRL-REG y EPP-REG (`taxonomy.ts:143-197`). Para armar un envío se marcan documentos a mano y se baja un ZIP (`bulk-download`) sin índice ni portada; «Exportar expediente» es por documento. Las carpetas de la raíz son por cláusula ISO (4_Contexto…10_Mejora), no por exigencia legal ni por mandante.
- **Debería:** Una vista «Carpeta de habilitación» con selector de faena y mandante (Arauco, Masisa, CMPC, Biodiversa) que liste cada exigencia con estado Vigente/Vencido/Falta (reutilizar `LegalFolderPanel` y `assessLegalFolder`), con los ítems por empresa de la skill 7.23 más los del FUF; botón «Descargar carpeta» que genere un ZIP con portada, índice y vigencias (Excel, regla del repo). Mostrar en la raíz de Registro documental un acceso a esa vista. Por trabajador va en PER.
- **Cruce:** —

### GOB-06 · Mayor · Los registros y estadísticas del art. 73-74 quedan incompletos en pantalla y en el Excel
- **Pantalla:** `/prevencion/indicadores`, `/prevencion/indicadores-material-ambiental` · capturas: `desktop-prevencion-indicadores.png`, `desktop-prevencion-indicadores-material-ambiental.png`
- **Requisito:** Registro de incidentes peligrosos; de accidentes del trabajo, de trayecto y enfermedades profesionales con sexo; de personas en vigilancia de la salud; tasas de accidentabilidad, frecuencia mensual y gravedad semestral; registros de exposición, accidentes, enfermedades y vigilancia diferenciados por sexo; protección de información sensible — **Fuente:** Arts. 73-75 DS 44 [LEY]; FUF 46-47.
- **Hoy:** Las tres tasas están bien definidas (alta calidad: fórmula versionada, HH, días de cargo, conciliación). Pero: (a) la desagregación por sexo existe sólo para la tasa anual y sólo en pantalla (`canonical-indicators-dashboard.tsx:151`); el Excel no tiene ninguna columna de sexo (`app/api/prevencion/indicadores/export/route.ts`, sin «sex»); (b) no hay enfermedades profesionales ni accidentes de trayecto en estas pantallas, ni registro de vigilancia de la salud; (c) «Daño material y ambiental» es otra pantalla con ceros, sin nota de que lo que exige la norma es incidente peligroso.
- **Debería:** Agregar al Excel una hoja «Registro art. 73» con fecha, lugar, sexo, tipo (trabajo, trayecto, enfermedad profesional, incidente peligroso), descripción, causas y acciones; y desagregar por sexo frecuencia y gravedad. Poner en `/indicadores` una nota o enlace «Registro de accidentes, trayecto y enfermedades» hacia INC y otro hacia vigilancia (RIE/higiene). Reunir bajo un mismo título «Estadísticas e incidentes peligrosos» las dos pantallas de indicadores, o enlazarlas entre sí.
- **Cruce:** relacionado con NORM-01/NORM-02 de la auditoría funcional (fórmula); este hallazgo es de cobertura de registros.

### GOB-07 · Mayor · Ley Karin: sin canal de denuncia, sin reloj de investigación y sin pantalla; los casos reservados sólo existen como API
- **Pantalla:** inexistente en `/prevencion` · captura: `desktop-prevencion-documentacion-modal-auto-subir-documento.png` (el texto dice que las denuncias no se cargan en la biblioteca)
- **Requisito:** Protocolo con identificación de riesgos psicosociales y medidas medibles; información semestral de los canales de denuncia; investigación por escrito y en reserva, 30 días, derivación a la IT en 3 días si no se investiga internamente, remisión del informe a la DT — **Fuente:** Art. 211-A y 211-C CT; art. 17 DS 21/2024; art. 58 N°2 j) DS 44 [LEY].
- **Hoy:** Existe `lib/services/prevention-reserved-cases.ts` (cifrado, miembros autorizados, categoría `ley_karin`, auditoría de acceso) y dos rutas `app/api/prevencion/casos-reservados`. No hay pantalla, ni fecha de recepción, ni plazo de 30 días ni de 3 días, ni constancia de difusión semestral de los canales. La biblioteca documental rechaza explícitamente denuncias (`documentacion-header-actions.tsx:211`).
- **Debería:** Una pantalla «Casos reservados» visible sólo a miembros autorizados: lista sin contenido sensible con N° de caso, faena, fecha de recepción, etapa (recibida, derivada a la IT en 3 días, investigación interna, informe a la DT) y cuenta regresiva de 30 días; el detalle cifrado se abre pidiendo propósito (reutilizar el patrón de `/privacidad/auditoria`). Más un registro «Difusión semestral de canales de denuncia» con fecha y medio. Nada de esto reproduce datos de personas en listados.
- **Cruce:** —

### GOB-08 · Mayor · Referencia obsoleta «ODI» en la taxonomía documental
- **Pantalla:** `/admin/taxonomia-sst` y categoría «Capacitación e inducciones» del selector de tipos · sin captura propia
- **Requisito:** «ODI» u «Obligación de Informar del DS 40» es hoy información de los riesgos laborales, art. 15 DS 44 — **Fuente:** Skill, regla 6 [LEY].
- **Hoy:** La descripción de la categoría dice «Asistencia, materiales, certificados, inducciones, ODI.» (`lib/services/prevention-documents/taxonomy.ts:105`). En el mismo grupo, los comentarios de `lib/prevention/cphs.ts` citan el DS 54 como histórico y no se muestran al usuario. (Otro «ODI» está en `re20-classification-options.ts:286`; corresponde a INC.)
- **Debería:** Cambiar el texto a «Asistencia, materiales, certificados, inducciones e información de riesgos laborales (art. 15 DS 44)» y correr el seed. Agregar un tipo documental «Información de riesgos laborales (art. 15 DS 44)» en la categoría, además del `IRL-REG` por faena, para que el prevencionista lo encuentre con el nombre vigente.
- **Cruce:** —

### GOB-09 · Mayor · La documentación preventiva no se registra como entregada al CPHS
- **Pantalla:** `/prevencion/documentacion/[id]`, pestaña Distribución · captura: `desktop-prevencion-documentacion-detalle-tab-distribucion.png`
- **Requisito:** Entregar al comité la documentación preventiva (MIPER, programa, informes) — **Fuente:** Art. 46 DS 44 [LEY]; FUF 37.
- **Hoy:** La distribución es por persona. Hay vínculo documento-comité (`prevention-documents/links.ts:249`), pero no un registro «entregado al CPHS de la faena X el día Y» ni una vista de sólo lectura para miembros del comité. El destinatario «Seleccionar persona» no ofrece «Comité Paritario» como grupo.
- **Debería:** En Distribución, la opción «Entregar al CPHS de la faena» que genere una fila por integrante vigente (o una fila de comité) con fecha y medio; y en la ficha del comité (CTL) una lista «Documentación recibida» con acceso para sus miembros. Para la MIPER y el programa, que la fecha de entrega al CPHS quede visible para el cruce con el art. 8.
- **Cruce:** —

### GOB-10 · Menor · Delegado de SST sin acta de asamblea, sin tope de 2 años y con panel confuso
- **Pantalla:** `/prevencion/faenas/[worksiteId]` · capturas: `desktop-prevencion-faenas-detalle.png`, `desktop-prevencion-faenas-detalle-modal-auto-designar-delegado.png`, `desktop-prevencion-faenas-detalle-cabrero.png`
- **Requisito:** Delegado elegido en asamblea con acta, mandato de hasta 2 años, facilidades del art. 37, sin fuero; CPHS con acta registrada en la DT dentro de 15 días hábiles — **Fuente:** Art. 66 DS 44 [LEY]; Dictamen SUSESO O-01-S-03147-2026; art. 36 DS 44 [LEY]; FUF 39-40 y 32.
- **Hoy:** «Designar delegado» pide persona, fecha y un término opcional; no hay acta, ni validación de 2 años (`prevention-cphs-organization.ts:51-54`). La ficha de Mininco (35 personas, con comité) muestra igual la sección «La faena no tiene delegado vigente», aunque no corresponde; la de Cabrero muestra «La faena no tiene comité paritario» con el delegado al día. «Registrar ante la DT» sólo guarda fecha y folio, sin comparar con los 15 días hábiles desde la elección.
- **Debería:** Mostrar sólo la sección del órgano exigible (la otra, plegada y con «no corresponde por dotación»). Pedir al designar el acta de asamblea (archivo o folio) y limitar el término a 2 años; agregar la nota «sin fuero». En el CPHS, mostrar «Plazo de registro ante la DT: dd-mm» calculado desde la fecha de elección, con alerta (el detalle del comité es de CTL).
- **Cruce:** —

### GOB-11 · Menor · Política de SST y listado maestro sin RIOHS
- **Pantalla:** `/prevencion/documentacion` · captura: `desktop-prevencion-documentacion.png`
- **Requisito:** Política de SST firmada por la dirección, fechada y difundida, con compromiso de cumplimiento normativo, participación y mejora continua, y enfoque de género — **Fuente:** Arts. 22 y 64 N°1 DS 44 [LEY]; FUF 1.
- **Hoy:** No hay tipo documental «Política de SST»: existe `POL` («Política declarada por la Gerencia General», con acuse). El RE-08 embebido trae «Política del Sistema Integrado» v2 y «Política de Alcohol y Drogas», sin tipado SST (`master-list-2026.ts`, filas 6 y 86), y no lista al RIOHS como documento: sólo «Entrega y Recepción de RIOHS» (RE-27).
- **Debería:** Tipo «Política de SST» con aprobación de la gerencia, firma, próxima revisión anual y acuse a toda la dotación. Incluir el RIOHS en el listado maestro con su versión. Dónde vive hoy el RIOHS y la política: sólo como documentos tipados; el prevencionista debe saber que sin tipo no cuentan para la carpeta.
- **Cruce:** —

### GOB-12 · Menor · La lista de documentos no muestra lo que un fiscalizador pregunta
- **Pantalla:** `/prevencion/documentacion` · capturas: `desktop-prevencion-documentacion.png`, `mobile-prevencion-documentacion.png`
- **Requisito:** Registro documental fidedigno con versión y vigencia — **Fuente:** Art. 72 DS 44 [LEY]; skill 7.0 [BP].
- **Hoy:** Columnas: Nombre, «Tipo» (que muestra el formato PDF, no el tipo documental), Actualizado, Tamaño. Con la página completa se ve que de los 12 archivos de la biblioteca sólo el PTS está clasificado; los otros 11 dicen «Sin clasificar: ábrelo para declarar su tipo y faena» (`documentacion-view-table-row.tsx:64`) y la carga masiva sin clasificar es una pestaña del modal. El contador «9 acuses pendientes · 1 vence en 30 días» sí está.
- **Debería:** Columnas Tipo documental, Código, Versión, Faena, Vigente hasta y Estado; filtro «Sin clasificar» y alerta de que un documento sin tipo no acredita nada. Renombrar la columna actual a «Formato».
- **Cruce:** —

### GOB-13 · Menor · Requisitos legales: registro vacío, evidencia en texto libre y brechas sin responsable ni plazo
- **Pantalla:** `/prevencion/requisitos-legales` · capturas: `desktop-prevencion-requisitos-legales.png`, `-tab-brechas.png`, `desktop-prevencion-requisito-legal.png`, `-modal-auto-nuevo-requisito.png`, `-modal-auto-evaluar-aplicabilidad.png`
- **Requisito:** Mantener y evaluar las obligaciones legales aplicables, con evidencia — **Fuente:** [BP] (matriz de requisitos legales del SGI, RE-03 en el listado maestro); los arts. 7, 8 y 14 DS 44 exigen coherencia entre documentos [LEY].
- **Hoy:** Funciona bien el flujo (borrador, revisión, publicación, aplicabilidad con aprobador distinto, CAPA al detectar brecha). Pero el registro nace vacío y se carga a mano (campos sin plantilla); la evidencia es texto («CAP-2026-001 · registro de capacitación»), no un enlace a documento ni a registro; la pestaña Brechas muestra «Cumplimiento parcial · evidencia registrada» sin responsable, plazo ni enlace a la CAPA (`legal-requirements-workbench.tsx:62`).
- **Debería:** Precargar un catálogo base por artículo (DS 44, Ley 16.744, DS 76, DS 594, art. 211 CT) con las fuentes que la skill verifica; en la evidencia, selector de documento del registro documental; y en Brechas mostrar responsable, plazo y enlace a la CAPA. Exportar con la fecha de próxima evaluación.
- **Cruce:** —

### GOB-14 · Menor · El inicio no resume el cumplimiento legal; los pendientes legales no suben a «Atención requerida»
- **Pantalla:** `/prevencion` · capturas: `desktop-prevencion.png`, `mobile-prevencion.png`
- **Requisito:** Que el Departamento vea qué le puede cobrar la DT o la SEREMI — **Fuente:** [BP]; materias de skill 6.3 [LEY].
- **Hoy:** «Atención requerida» incluye PPA, ocurrencias del programa, inspecciones, evaluaciones y CPHS (`lib/services/prevention-attention.ts:117-202`); no incluye acuses de documentos pendientes o RIOHS por revisar, estructura preventiva con brecha, denominadores de indicadores sin cargar, ni solicitudes de privacidad vencidas (la lista de privacidad muestra una «vencida hace 163 días» que no sube al inicio). «Módulos disponibles» repite el menú lateral.
- **Debería:** Agregar fuentes a `getPreventionAttention`: documentos con acuses atrasados y vencimientos (`counters.expiringSoon`), RIOHS sin revisión anual, faena con órgano exigible sin constituir, mes sin denominadores, solicitudes de derechos con plazo vencido. Una fila de cuatro cifras arriba (estructura, documentos, indicadores, solicitudes) en lugar de la lista de módulos.
- **Cruce:** —

### GOB-15 · Menor · Indicadores: la aprobación depende de un segundo usuario y la evidencia es texto
- **Pantalla:** `/prevencion/indicadores` · capturas: `desktop-prevencion-indicadores-tab-denominadores.png`, `-tab-datos-del-sistema-anterior.png`
- **Requisito:** Tasas calculables sobre HH y dotación confiables — **Fuente:** Art. 73 DS 44 [LEY].
- **Hoy:** Quien prepara no aprueba; sin segundo usuario el mes queda en revisión y la pantalla no dice quién debe aprobar; evidencia de HH y dotación es texto libre sin archivo (FR-15). En «Total de faenas» no se pueden cargar denominadores («Selecciona una faena para cargarlos»). La ficha de faena avisa bien cuando dotación del padrón y declarada difieren (35 vs 32).
- **Debería:** Mostrar «Pendiente de aprobación por: <rol>» y adjuntar archivo (planilla de HH, Talana). Dejar un botón «Ir a la faena» en la vista total.
- **Cruce:** FR-15

### GOB-16 · Menor · La vista previa de un documento muestra un JSON de error en bruto
- **Pantalla:** `/prevencion/documentacion/[id]` · capturas: `desktop-prevencion-documentacion-detalle.png`, `mobile-prevencion-documentacion-detalle.png`
- **Requisito:** Que el documento acreditado se pueda abrir en la fiscalización — **Fuente:** Art. 72 DS 44 [LEY].
- **Hoy:** La vista previa renderiza `{"error":"Archivo no encontrado"}` con el casillero «Pretty-print». Probablemente es la siembra (el binario no existe en el disco de la prueba): **No verificado**. Aun así, la UI deja una caja gris de 450 px con un JSON.
- **Debería:** Un estado de error con texto en español («No se pudo abrir el archivo; el registro existe pero el archivo no está. Avisa a TI») y marca en la regularización documental cuando falta el binario.
- **Cruce:** —

### GOB-17 · Observación · Datos personales: la skill no cubre la ley de protección de datos
- **Pantalla:** `/prevencion/privacidad/**` · capturas: `desktop-prevencion-privacidad.png`, `-solicitudes.png`, `-solicitud.png`, `-auditoria.png`
- **Requisito:** Derechos del titular y reserva de datos de salud y denuncias — **Fuente:** No verificado: ni la Ley 19.628 ni la Ley 21.719 están en la skill. Sí consta el art. 73 inc. final DS 44 (proteger información sensible) [LEY].
- **Hoy:** Seis derechos con plazos y vencidas visibles, validación de identidad, evidencia de ejecución y bitácora de accesos con propósito, permitidos y denegados, sin mostrar el contenido clínico. Es lo mejor resuelto del grupo.
- **Debería:** Verificar con el abogado los plazos y derechos vigentes y la vigencia de la Ley 21.719 antes de afirmar que el módulo cumple. En la lista, el RUN se muestra completo junto al nombre; para la lista general basta nombre y faena (el RUN en el detalle).
- **Cruce:** —

### GOB-24 · Mayor · El PTS no pide acuse ni evaluación de comprensión, y su entrega no queda como parte del art. 15
- **Pantalla:** `/prevencion/documentacion/[id]` de un documento tipo PTS · captura: `desktop-prevencion-documentacion-detalle.png` y `-tab-distribucion.png` (el PTS sembrado «Procedimiento de bloqueo y etiquetado de energías»)
- **Requisito:** Información de riesgos antes de iniciar labores que incluya los procedimientos de trabajo seguro (art. 15 N°3), con registro de difusión y evaluación de comprensión; es la materia más sancionada (skill 6.3 y 7.6) — **Fuente:** Art. 15 inc. 3 DS 44 [LEY]; FUF 21-22.
- **Hoy:** El tipo `PTS` tiene `requiresAcknowledgment: false` (`lib/services/prevention-documents/taxonomy.ts:225`): publicar una versión no genera acuses y acredita la N°43 sin que nadie lo haya recibido. La pestaña Distribución sí permite asignar destinatarios a mano (motivo obligatorio), pero no hay plazo, no se asigna por puesto o tarea y no hay evaluación de comprensión; nada lo enlaza al registro de información de riesgos de la persona (PER).
- **Debería:** Dejar `requiresAcknowledgment: true` en `PTS` con distribución por puesto (las personas cuyo puesto tiene el riesgo en la MIPER) y por cada nueva versión; agregar «Evaluación de comprensión» (preguntas cortas o firma de la persona y de quien informa) y que el acuse alimente el registro art. 15 de la persona. En la ficha, contador «Acusados / pendientes / sin evaluación».
- **Cruce:** Revisar con PER (información de riesgos art. 15).

### GOB-25 · Mayor · Un PTS no puede declarar los riesgos de la MIPER que controla; la N°43 se acredita con cualquier PTS publicado
- **Pantalla:** `/prevencion/documentacion/[id]` · captura: `desktop-prevencion-documentacion-detalle.png` («Vínculos operacionales»: sólo `emergency_plan`; el selector parte en «Trabajador» y pide «Identificador exacto»)
- **Requisito:** El PTS recoge los riesgos de la MIPER de la tarea con controles en orden jerárquico, y los procedimientos cubren las tareas de riesgo (cadena MIPER → PTS, sección 8) — **Fuente:** Arts. 7, 9, 10 y 15 DS 44 [LEY]; skill 7.6 y 8.
- **Hoy:** Los tipos de vínculo son `worker, worksite, pdtp_activity, committee, incident, training, epp_delivery, emergency_plan…` (`links.ts:25-41`); no existe `miper_entry` ni riesgo. Publicar un PTS acredita la actividad N°43 (`pdtpActivityNumbers: [43]`, `taxonomy.ts:227`) sin comprobar cuántas tareas críticas de la MIPER (altura, izaje, bloqueo, conducción, lodos) tienen PTS. Los 18 procedimientos operativos del RE-08 (DO-14 Ampliroll, DO-30 Izaje, DO-60 Bloqueo, etc.) quedan sin tipo `PTS` por decisión de sembrado.
- **Debería:** Vínculo «Riesgo de la MIPER que controla» (multiselección de filas de la MIPER vigente) y «Tarea o puesto». En la MIPER, columna «PTS» por fila Importante o Intolerable, y alerta «tarea crítica sin PTS vigente». La N°43 debería mostrar cobertura (n de m tareas críticas) y no sólo el hecho de existir un PTS. Reutilizar el cuadro de vínculos de `document-links-card`.
- **Cruce:** Cadena de RIE (MIPER); relacionado con la sección 8 de la skill.

### GOB-26 · Mayor · El PTS no estructura EPP, emergencias de la tarea, sustancias ni manual del fabricante
- **Pantalla:** `/prevencion/documentacion/[id]` y modal «Cambiar clasificación» · capturas: `desktop-prevencion-documentacion-detalle.png`, `desktop-prevencion-documentacion-detalle-modal-auto-cambiar-clasificaci-n.png`
- **Requisito:** EPP requerido y certificado; actuación ante emergencias propias de la tarea; HDS de sustancias; para máquinas y herramientas, contenido de los manuales del fabricante y programa de operación y mantención — **Fuente:** Arts. 10, 13, 15 N°2 y N°4 DS 44 [LEY]; FUF 12; Chome (bloqueo, izaje, altura, lodos) [BP; LEY si la tarea existe]; Reglas Clave de Arauco [MANDANTE].
- **Hoy:** Un PTS es un archivo más con título, vigencia y versión; la ficha sólo permite clasificarlo (tipo y faena). El único metadato de contenido es el vínculo opcional a un plan de emergencia (en el ejemplo, aislación de energías ligada a `emergency_plan`). No hay campos para EPP, equipo o máquina, manual del fabricante, programa de mantención ni HDS. La vista previa muestra `{"error":"Archivo no encontrado"}` (ver GOB-16), así que ni siquiera se puede verificar el contenido.
- **Debería:** Un bloque «Contenido mínimo» en el PTS, igual al del RIOHS (`RiohsChecklist`, mismo patrón): casillas con el artículo y, por cada una, página del archivo: riesgos de la MIPER, controles jerárquicos, EPP con certificación, emergencia de la tarea, HDS (si hay sustancias), para máquinas «manual del fabricante incorporado» y «programa de mantención». Campo «Equipo o máquina» enlazado a flota. Alerta si el PTS está publicado con casillas faltantes y bloquear la acreditación de la N°43 hasta completarlas.
- **Cruce:** —

## Usabilidad y móvil (sin efecto normativo directo)
- GOB-18 · Menor · Móvil, `/prevencion/documentacion/regularizacion`, `/privacidad/solicitudes`, `/faenas` · las tablas se cortan a 390 px (en regularización sólo se ve Severidad y Documento; la columna «Acción requerida» y «Abrir expediente» quedan fuera de pantalla; en solicitudes se pierde «Acciones») → pasar a tarjetas apiladas en móvil, como ya se hace en otras listas.
- GOB-19 · Menor · `/prevencion/indicadores` · «Motor canónico · fórmula ds44-art73-2026-v3», «Casos por calificar» y «Datos del sistema anterior» son jerga interna → «Cálculo según art. 73 DS 44», «Accidentes sin clasificar» y «Comparación con el sistema anterior», dejando la versión de fórmula en un tooltip.
- GOB-20 · Menor · `/prevencion/faenas` · en las tarjetas «Con brecha: Sin brechas» y «Mandatos vencidos: Vigentes» el valor es texto en tipografía de cifra; confunde (el rótulo habla de vencidos y la cifra dice «Vigentes») → mostrar «0» con la leyenda «Sin mandatos vencidos».
- GOB-21 · Menor · `/prevencion/documentacion/[id]` · «Vínculos operacionales» muestra el código interno `emergency_plan`, y el formulario pide «Tipo de entidad» e «Identificador exacto» (con «Trabajador» preseleccionado) → lista en español con buscador («Plan de emergencia: nombre»).
- GOB-22 · Menor · `/prevencion` · «Ocurrencia vencida del programa · N°2» y «N°3» no dicen de qué programa ni qué número es → «Actividad N°2 del programa de trabajo, vencida el dd-mm».
- GOB-23 · Observación · `/prevencion/documentacion` · el título de la página es «Registro documental» y la ruta «Documentación» (migas de pan) → un solo nombre.

## Lo que está bien resuelto (breve)
- Umbrales de estructura (25 y 10) correctos, con la regla de que un comité vigente cubre al delegado, y aviso cuando la dotación del padrón no coincide con la declarada.
- RIOHS modelado como documento versionado con acuse nominativo, plazo de entrega, obligación por faena en el programa y checklist del art. 58 que bloquea publicar (falta completarlo: GOB-01).
- Indicadores: fórmula versionada, factor 1.000.000, días de cargo, casos provisionales que impiden cerrar, conciliación con el sistema anterior, Excel con fuentes, aprobador y huella SHA-256.
- Regularización documental: dice por qué un expediente no sirve como evidencia y exporta los hallazgos.
- Derechos del titular y auditoría de accesos: plazos con cuenta regresiva y trazabilidad de permitidos/denegados sin exponer contenido clínico.
- Registro de requisitos legales con aprobación segregada, versión y vigencia por artículo.

## No verificado / dudas para el prevencionista
- Tabla de categoría y dedicación del experto (art. 55 DS 44): publicada como imagen. Comprobar en LeyChile antes de modelarla.
- Organismo administrador y cotización adicional de Chome: **Verificar** (no confirmados). Son campos que hoy no existen en la ficha de faena.
- Si el RIOHS vigente de Chome incluye hoy el protocolo de acoso (art. 154 N°12 CT) y la política de alcohol y drogas con el procedimiento exigido: la app no lo permite acreditar (GOB-01).
- Dónde vive hoy el RIOHS real, su versión y su ingreso a la web de la DT: la app tiene el tipo documental pero en producción casi no se usa; la dotación de la empresa (¿más de 100?) cambia si corresponde Departamento.
- La Ley 19.628/21.719 y sus plazos no están en la skill (GOB-17).
- Si el binario «Archivo no encontrado» (GOB-16) es un efecto de la siembra o un problema real de almacenamiento: confirmar en producción.
- No pude comprobar en pantalla el contenido del Excel de indicadores ni del expediente; las conclusiones sobre columnas salen del código (`app/api/prevencion/indicadores/export/route.ts`, `app/api/prevencion/documentacion/[id]/expediente/route.ts`).
