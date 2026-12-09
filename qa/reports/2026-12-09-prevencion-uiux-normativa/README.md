# Prevención: lo que hay hoy y lo que debería haber según la normativa SST chilena

**Fecha:** 2026-12-09 · **Base revisada:** `main` en `18cef0f55`, build de producción contra una base desechable sembrada (no producción) · **Corte normativo:** 30-11-2026 (skill `/prevencion`)

Este informe responde a una pregunta: ¿le alcanza hoy el módulo de Prevención a un prevencionista de Chome para cumplir lo que exige la normativa y para demostrarlo ante la Dirección del Trabajo (DT), la SEREMI de Salud o un mandante? Se revisaron con datos sembrados las 96 rutas de `/prevencion` que conoce el manifiesto de capturas, más variantes con datos de otras faenas, y se contrastaron con el DS 44 y las normas que lo acompañan. No es el 100 % de los estados posibles del módulo: el alcance exacto está en §14.

No es asesoría legal. El prevencionista firma y responde; ante una duda de interpretación hay que consultar al organismo administrador, la DT o la SEREMI.

---

## 1. Contexto y supuestos

- **Entidad:** Servicios Industriales Chome, contratista de Arauco, Masisa, CMPC y Biodiversa, con unas 10 faenas activas.
- **Dotación (supuesto):** más de 100 personas trabajadoras en la entidad, así que corresponde Departamento de Prevención (art. 50 DS 44), y más de 25 en al menos una faena, así que corresponde CPHS (art. 23). No se confirmó con RR.HH.
- **Organismo administrador y cotización adicional:** no confirmados (**Verificar**). Afectan la categoría del experto (art. 54), la DIAT y a quién se avisa.
- **Vigencia normativa:** no se volvió a consultar LeyChile en esta sesión. La revisión se hizo 9 días después del corte de la skill, bajo el umbral de 90 días de la regla 2.8.
- **Datos:** todas las cifras de las capturas son de siembra. Sirven para ver la pantalla con contenido, no para medir el estado real de Chome.

## 2. Veredicto

**NO APTO todavía como sistema de cumplimiento del DS 44.** Hay 11 hallazgos críticos (la skill da «no apto» con uno).

El módulo registra y deja trazas con cuidado. Tiene bien resueltos el expediente RE-20 con su DIAT, la metodología VEP de la guía ISP, la segregación de funciones, las versiones selladas con huella, la captura de inspecciones en el teléfono y la reserva de los datos sensibles. Las brechas están en otro lado: en lo que **no existe** y en indicadores verdes que **afirman un cumplimiento que nadie verifica**.

Las tres materias más sancionadas por la DT en 2025 (skill 6.3) tienen hoy una brecha crítica cada una:

| Materia más sancionada (informe SPS 2025) | Casos | Hoy en la app | Hallazgo |
|---|---|---|---|
| 1. No informar los riesgos, las medidas y los procedimientos (art. 15) | 156 | No existe un registro de la información de riesgos por persona, ni su firma | PER-01, PER-02 |
| 2. MIPER que no considera todos los agentes y factores (art. 7) | 62 | «Riesgos completos 210/210» mide campos llenos, no cobertura | RIE-01 |
| 3. Reglamento interno sin actualizar o sin registrar (arts. 56-57) | 39 | El checklist del RIOHS marca «100 %» sin acoso, violencia ni alcohol y drogas | GOB-01 |

## 3. Resumen en cifras

| Grupo | Alcance | Crítico | Mayor | Menor | Observación | Total |
|---|---|---|---|---|---|---|
| [GOB](grupos/GOB.md) | Gobierno, documentos y registros | 1 | 11 | 12 | 2 | 26 |
| [RIE](grupos/RIE.md) | MIPER, mapa y emergencias | 1 | 13 | 13 | 6 | 33 |
| [PRG](grupos/PRG.md) | Programa preventivo | 2 | 10 | 11 | 4 | 27 |
| [PER](grupos/PER.md) | Personas: información, capacitación y EPP | 3 | 10 | 8 | 5 | 26 |
| [INC](grupos/INC.md) | Incidentes y coordinación | 3 | 9 | 8 | 5 | 25 |
| [CTL](grupos/CTL.md) | Inspecciones, permisos y CPHS | 1 | 13 | 10 | 4 | 28 |
| **Total** | | **11** | **66** | **62** | **26** | **165** |

Los menores y las observaciones incluyen los ítems de usabilidad y móvil de cada grupo, que no tienen efecto normativo directo.

Los IDs (`GOB-07`, `PER-03`…) son de este informe. Los de la auditoría funcional del 2026-11-30 se citan como «AF INC-05» y los de las fricciones de siembra como «FR-09».

## 4. Las brechas que más pesan

1. **Información de riesgos del art. 15 (PER-01, PER-02, PER-05, PER-07).** Hoy hay una casilla «Inducción IRL» en el acta de trabajador nuevo y un archivo por faena. No queda registrado qué se informó (lugar, riesgos y medidas, PTS, sustancias), de qué puesto de la MIPER, quién lo informó ni cuándo, y la persona trabajadora no firma. Es la materia con más multas.
2. **Curso de 8 horas del art. 16 (PER-03, PER-04).** No hay soporte. La guía de la Res. Ex. 1.117/2026 rige desde el 01-11-2026 y pide nómina por RUN, facilitador con RUN y título, módulos en 3 meses como máximo y certificado individual. La nómina por persona de Capacitación se retiró en septiembre (FR-16).
3. **Accidente grave o fatal en terreno (INC-01 a INC-03, INC-22, INC-23).** Al reportar no aparecen el teléfono 600 42 000 22, la SEREMI, la Inspección del Trabajo ni los datos que hay que dar al avisar. Una caída de más de 1,8 m sin lesión aparente pasa como incidente peligroso. El reporte sin conexión no dice que hay que llamar. Los avisos a la DT y la SEREMI nacen vencidos, así que uno hecho a los 38 minutos queda «fuera de plazo» (INC-22), y la suspensión no tiene hora (INC-23). Además, según el código, un accidente de trayecto marcado grave abriría avisos a fiscalizadores que no corresponden.
4. **MIPER sin cobertura (RIE-01, RIE-02, RIE-07).** La matriz se organiza por actividad y el puesto es un texto libre. Ninguna regla compara la matriz con los puestos reales, con los factores del art. 7 (psicosocial, violencia y acoso, calor, UV) ni con los riesgos propios de Chome.
5. **Programa sin vínculo con la MIPER y sin representante legal (PRG-01, PRG-02, RIE-03, PRG-07).** El programa de la siembra quedó «Activo» con «0/87 actividades con fuente». Los riesgos Importantes no exigen actividad en el programa, el reloj de 30 días se cierra con un solo vínculo y la aprobación la dan «JDPR» y «Legal y RRHH», no el representante legal que nombra el art. 8.
6. **Reglamento interno (GOB-01, GOB-02, GOB-03).** Al checklist le faltan las letras i) y j) del art. 58 N°2 y lo del art. 154 CT. Tampoco hay registro del ingreso en la DT ni de la consulta previa de 30 y 10 días. La constancia de entrega admite exenciones en lote con motivo libre.
7. **Izaje (CTL-01, CTL-15).** No hay plantilla de grúa, alzahombre, horquilla ni accesorios, ni plan de izaje. El catálogo de tipos de permiso no se siembra fuera del seed de demostración. La skill clasifica el izaje sin control como crítico.
8. **Obligaciones sin ninguna pantalla:** Ley Karin (GOB-07), plan de calor del art. 98 bis DS 594 (RIE-16), sustancias peligrosas y lodos (RIE-17), riesgo grave e inminente (RIE-15), evaluación anual de eficacia del art. 14 (PRG-05), informe mensual del experto del art. 52 N°15 (PRG-06) y registro del Departamento y del experto (GOB-04).
9. **CPHS (CTL-04 a CTL-11).** La certificación dice «Cumple» sin verificar la paridad del art. 29. El registro en la DT no calcula los 15 días hábiles. La elección no se registra. El curso de orientación se «declara». Las actas no se pueden imprimir ni entregar.
10. **Referencias obsoletas a la vista (INC-08, PER-06, GOB-08, CTL-12, CTL-13).** Aparecen «ODI» en el expediente RE-20, en la taxonomía documental y en las plantillas, «DS 40» en 8 plantillas de inspección y «DS 54» en las 12 sesiones del programa del CPHS. La skill las reporta siempre como Mayor.

## 5. Hoy vs debería, por obligación

Estado: **Cubre** · **Parcial** · **No cubre**. Sigue la cadena del DS 44 (skill sección 8) y después las obligaciones de estructura y los riesgos propios de Chome.

### 5.1 La cadena del DS 44

| # | Obligación | Fuente | Hoy en la app | Debería haber | Estado | Hallazgos |
|---|---|---|---|---|---|---|
| 1 | MIPER | Art. 7; FUF 2-6 [LEY]; guía ISP Res. Ex. E668/2025 [GUÍA] | Escalas P×C 1-2-4 y bandas de la guía ISP correctas, nivel calculado, medida con tipo de control, responsable y plazo. Flujo de revisión con segregación y versión sellada con huella. Importador del formato RE-04 | Puesto como unidad mínima, cruce con la nómina; cobertura de factores del art. 7 y de los riesgos de Chome; riesgo residual; personas sensibles y enfoque de género; código ISP; vigencia y próxima revisión visibles; difusión ligada a la versión sellada (hoy va aparte, como documento «MIPER-DIF» con acuses) | Parcial | RIE-01 a RIE-09 |
| 2 | Programa preventivo ≤ 30 días desde la MIPER | Art. 8; FUF 8-11 [LEY] | PDTP con 87 actividades y responsable por cargo; ciclo borrador → JDPR → Legal y RRHH → activo; RE-36 exportable; cierres mensuales inmutables. El reloj de 30 días existe, pero sólo se ve en «Cobertura» | Cada riesgo Importante o Intolerable con medida, plazo y responsable en el programa; aprobación del representante legal; contenido mínimo del art. 8 verificado (alcohol y drogas, vida saludable, conducción); difusión y remisión al CPHS antes de activar | Parcial | PRG-01 a PRG-04, PRG-07, PRG-08, RIE-03 |
| 3 | Evaluación anual de cumplimiento y eficacia | Art. 14; FUF 20 [LEY] | «Cierre anual» = todos los meses cerrados. La eficacia se verifica por acción correctiva, no por programa | Formulario de evaluación anual con conclusiones, eficacia por objetivo y medidas de mejora | No cubre | PRG-05 |
| 4 | Informe mensual escrito del experto e informe anual | Art. 52 N°15 [LEY] | El cierre mensual congela el RE-36 y avisa a roles internos; el CPHS no lo recibe | Cierre rotulado como informe mensual del experto, con acuse de la empresa y acceso del CPHS y de las personas trabajadoras | No cubre | PRG-06 |
| 5 | Mapa de riesgos | Arts. 62-63; Res. Ex. 129/2025 [LEY][GUÍA]; FUF 53 | Plano subido con puntos de color, cada uno ligado a un peligro de la MIPER publicada | Leyenda y símbolos según la guía, fecha y versión de la MIPER, aviso cuando la matriz cambia, impresión para los sitios visibles, participación del CPHS | Parcial | RIE-10, RIE-11 |
| 6 | Procedimientos de trabajo seguro | Arts. 10 y 15 N°3 [LEY] | Tipo documental «PTS» con vigencia de 24 meses; acredita la actividad N°43 al publicar. No pide acuse de las personas trabajadoras y no se liga a la MIPER ni al permiso | PTS ligado a los riesgos de la MIPER que controla, entregado como parte del art. 15 con acuse y evaluación de comprensión, y seleccionable desde el permiso | Parcial | GOB-24 a GOB-26, CTL-14 |
| 7 | Información de riesgos laborales (ex «ODI») | Art. 15; FUF 21-22 [LEY] | Casilla «Inducción IRL» en el acta de trabajador nuevo y un archivo por faena | Registro por persona y puesto, antes de iniciar labores y ante cada cambio, con los contenidos N°1 a N°4, la versión de la MIPER usada y la firma de la persona y de quien informa | No cubre | PER-01, PER-02, PER-05 a PER-07 |
| 8 | Curso de capacitación de 8 horas | Art. 16; FUF 23-24 [LEY]; Res. Ex. 1.117/2026 [GUÍA] | Nada. El modelo de asistentes por persona se retiró en septiembre | Curso por persona: 7 temas, horas (≥ 8), módulos en ≤ 3 meses, facilitador con RUN y título, nómina por RUN, certificado y vencimiento a 2 años | No cubre | PER-03, PER-04 |
| 9 | EPP sin costo, certificado, con procedimiento y capacitación de 1 hora | Art. 13; FUF 14-19 [LEY] | Brecha de EPP que cruza dotación, requisito por cargo y entregas reales de Bodega, con Excel | Requisito ligado al peligro de la MIPER; marca, modelo y certificación en la entrega; firma obligatoria; capacitación de 1 hora registrada con asistentes, relator y evaluación | Parcial | PER-08 a PER-10 |
| 10 | Plan de emergencia y simulacro anual | Art. 19; FUF 27-28 [LEY] | Plan por faena con escenarios, roles, contactos e inventario de extintores; contenido congelado al aprobar; simulacro con evidencia y derivación a CAPA | Escenarios mínimos de Chome (calor, accidente en ruta, emergencia en faena del mandante), VEP por escenario, cruce con la MIPER, aprobador y difusión visibles, participantes del simulacro | Parcial | RIE-12 a RIE-14 |
| 11 | Riesgo grave e inminente | Art. 18 DS 44; art. 184 bis CT; FUF 26 [LEY] | Sólo una casilla en la certificación del CPHS | Registro con hora de la interrupción, evacuación y aviso, que dispare la revisión del plan y del programa | No cubre | RIE-15 |
| 12 | Accidente grave o fatal | Art. 76 Ley 16.744; Compendio SUSESO, Libro IV, letra D [LEY][SUSESO/OAL] | Elegir «Grave» o «Fatal» fuerza «Operación suspendida» y medidas inmediatas; se abren carriles de aviso a la DT y a la SEREMI; el reinicio pide la autorización del fiscalizador con folio y documento | Criterios de grave sin lesión (caída de más de 1,8 m, rescate, afectación masiva); guía de aviso con 600 42 000 22 y los datos a dar, también sin conexión; hora real de la suspensión y de cada aviso; trayecto fuera de este camino | Parcial | INC-01 a INC-04, INC-06, INC-22, INC-23; FR-23, FR-24 |
| 13 | DIAT en ≤ 24 horas y DIEP | Art. 71 b) DS 101 [LEY] | Etapa DIAT con borrador, plazo visible y registro de folio y hora | Etapa DIEP equivalente para enfermedad profesional, ligada a la vigilancia de la salud | Parcial | INC-07 |
| 14 | Investigación de accidentes, incidentes peligrosos y enfermedades | Art. 71; FUF 59 [LEY] | Expediente RE-20 de 7 etapas, árbol de causas, sección de enfoque de género, CAPA con responsable y plazo, verificación «Se actualizó la matriz» | Sección de género obligatoria al cerrar; vía corta para incidentes sin lesión; etiquetas en español en CAPA | Cubre, con brechas | INC-05, INC-08, INC-11 |
| 15 | Revisión de la MIPER anual y tras accidentes | Art. 7 inc. final; FUF 6 [LEY] | El backend fija la revisión a 365 días al sellar y el RE-20 pregunta si se actualizó la matriz. La pantalla de la MIPER no muestra la próxima revisión | Vigencia y próxima revisión en la ficha de la MIPER; accidentes del período sin riesgo vinculado como alerta | Parcial | RIE-09 |

### 5.2 Estructura preventiva y registros

| # | Obligación | Fuente | Hoy en la app | Debería haber | Estado | Hallazgos |
|---|---|---|---|---|---|---|
| 16 | Reglamento interno (RIOHS) | Arts. 56-61 DS 44; arts. 153-154 CT; FUF 49-51 [LEY] | Documento versionado con acuse nominativo y checklist del art. 58 que bloquea publicar | Checklist completo (art. 58 N°2 i y j, art. 154 N°12 CT, alcohol y drogas); registro del ingreso en la DT; consulta previa de 30 y 10 días; revisión anual; constancia de entrega sin exenciones en lote | Parcial | GOB-01 a GOB-03 |
| 17 | Política de SST | Arts. 22 y 64 N°1; FUF 1 [LEY] | Tipo documental «Política» con acuse | Firma de la dirección, fecha, difusión y presencia en el listado maestro | Parcial | GOB-11 |
| 18 | Departamento de Prevención y experto | Arts. 50-55 [LEY] | No se registra | Experto con inscripción en la SEREMI, categoría, dedicación y fecha de contratación; alerta si falta | No cubre | GOB-04 |
| 19 | CPHS | Arts. 23-47; FUF 30-38 [LEY] | Comité 3+3 con suplentes, calendario de sesiones, quórum, acuerdos con plazo que nacen como CAPA, alerta por faena con más de 25 sin comité | Elección registrada; paridad del art. 29; registro en la DT con 15 días hábiles; curso de orientación con evidencia; reunión extraordinaria con motivo y gatillo; actas imprimibles; documentación entregada; funciones del art. 47 | Parcial | CTL-04 a CTL-12 |
| 20 | Delegado de SST | Art. 66; FUF 39-40 [LEY] | Delegado con fecha de inicio y término manuales | Acta de asamblea, tope de 2 años | Parcial | GOB-10 |
| 21 | Registros y estadísticas | Arts. 73-75; FUF 46-47 [LEY] | Tasas de accidentabilidad, frecuencia y gravedad con fórmula versionada, días cargo y Excel con huella | Sexo en cada persona de un incidente (hoy ningún formulario lo escribe); registro de vigilancia de la salud; registros diferenciados por sexo | Parcial | GOB-06, INC-05; FR-26 |
| 22 | Vigilancia ambiental y de la salud | Arts. 67-69; FUF 54-57 [LEY] | Catálogo de protocolos MINSAL por faena, agentes con límite, GES, mediciones y ciclos de control | Solicitud de incorporación al organismo administrador, asistencia como tiempo trabajado, traslado de puesto; nivel de acción por agente | Parcial | RIE-18 a RIE-20 |
| 23 | Ley Karin | Arts. 211-A y 211-C CT; DS 21/2024 [LEY] | Casos reservados sólo como API, sin pantalla | Canal de denuncia, reloj de 30 días, derivación a la IT en 3 días, información semestral de canales, violencia y acoso en la MIPER | No cubre | GOB-07, INC-13 |
| 24 | Coordinación con mandantes | Art. 20 DS 44; DS 76 [LEY] | Registro de coordinaciones y fiscalizaciones con medidas prescritas como CAPA y alerta de reciprocidad | Lista de lo que se intercambia (riesgos, programa, dotación, plan de emergencia); fecha del acta, plazo oficial y adjunto en fiscalizaciones; aviso al mandante tras un accidente | Parcial | INC-09 |
| 25 | Registro documental y carpeta para fiscalización o mandante | Art. 72; FUF 60 [LEY]; Arauco v03 Anexo 3 [MANDANTE] | Registro documental con vigencias y regularización; carpeta de cinco tipos | Carpeta por empresa y por trabajador armada con un clic, con lo que pide la habilitación del mandante | Parcial | GOB-05, PER-12 |

### 5.3 Riesgos propios de Chome

| # | Obligación | Fuente | Hoy en la app | Debería haber | Estado | Hallazgos |
|---|---|---|---|---|---|---|
| 26 | Inspecciones y chequeo de equipos | Art. 8 inc. final; art. 10 [LEY] | Plantillas versionadas, captura móvil con autoguardado y cola sin conexión, CAPA y OT correctiva automáticas | Chequeo preuso antes de operar, con «no operar» que avise al jefe de faena en el momento | Parcial | CTL-02, CTL-03, CTL-18 |
| 27 | Permisos de trabajo (altura, caliente, espacio confinado, bloqueo) | Art. 184 CT; arts. 9-10 DS 44 [LEY]; estándar [MANDANTE] | Ciclo completo con controles verificados, aislaciones, mediciones con calibración y acuse de la cuadrilla | Tipos de permiso precargados; selector de peligros de la MIPER y del PTS; impreso para el punto de trabajo | Parcial | CTL-14 a CTL-16 |
| 28 | Izaje | Art. 184 CT; art. 10 [LEY]; plan de izaje [MANDANTE/BP] | Nada | Chequeos de grúa, alzahombre, horquilla y accesorios; permiso de izaje con plan (peso, radio, tabla de carga, % de utilización, viento, líneas eléctricas); certificaciones con vencimiento | No cubre | CTL-01 |
| 29 | Calor | Art. 98 bis DS 594 [LEY] | Nada | Alerta diaria, evaluación por puesto, plan de calor con el organismo administrador, escenario en el plan de emergencia | No cubre | RIE-16 |
| 30 | Sustancias peligrosas y lodos | DS 57/2019, DS 43/2015, DS 148/2003, DS 298/1994, DS 4/2009 [LEY] | Nada | HDS por producto, datos al art. 15 N°4, transporte (número ONU, rótulos, HDS del expedidor), clase y autorización del lodo | No cubre | RIE-17 |
| 31 | Alcohol y drogas | Art. 8; art. 154 CT; Ord. DT 3032/047; Dictamen SUSESO 92064-2025 [LEY] | Formulario de alcotest con resultado | Consentimiento, método de selección impersonal, sustancias, reserva y enlace al reglamento interno | No cubre | PRG-09, PRG-03 |
| 32 | Conducción y jornada de choferes | Art. 8; art. 59 N°9; art. 25 bis CT [LEY] | No se evaluó en pantalla | Licencia vigente por clase y control de jornada y descansos | No verificable | §13 |

## 6. Patrones que se repiten

Estos problemas aparecen en varios grupos. Conviene arreglarlos como uno solo y no pantalla por pantalla.

1. **Indicadores verdes que no miden cumplimiento.** «Riesgos completos 210/210» (RIE-01), «100 % declarado» en el RIOHS (GOB-01), la certificación del CPHS «Cumple» sin paridad (CTL-04), un programa «Activo» con 0 de 87 actividades ligadas a la MIPER (PRG-01) y un acta «Cerrado, 0 de 27 respondidos, apto» (PER-14). Ante una fiscalización, el verde de la pantalla no sirve de defensa y puede inducir a error. *Regla común:* separar «datos completos» de «cumple» y no mostrar «cumple» si ninguna regla lo verifica.
2. **Registros por faena donde la ley pide uno por persona.** La información de riesgos, el curso de 8 horas, la capacitación de EPP y la nómina de capacitación se registran hoy como un archivo o una casilla por faena (PER-01, PER-03, PER-04, PER-10, PER-13; FR-16). Los arts. 13, 15 y 16 se fiscalizan por persona: la ficha del trabajador tiene que reunirlos (PER-11).
3. **La persona trabajadora no firma.** No hay firma en el acta de trabajador nuevo, es opcional en la entrega de EPP y en CPHS y permisos se escribe el nombre a mano (PER-02, PER-09, CTL-20, GOB-03). El captador de firmas ya existe en Inspecciones y en las entregas de Bodega.
4. **La cadena no está amarrada.** MIPER, programa, mapa, PTS, permisos, EPP e información de riesgos viven cada uno en su pantalla. Nada verifica que un riesgo Importante tenga actividad, que el mapa refleje la matriz vigente ni que el EPP exigido responda a un peligro, ni que un PTS declare qué riesgos controla (PRG-01, RIE-03, RIE-10, RIE-11, RIE-12, GOB-25, CTL-14, PER-07, PER-08).
5. **La difusión no queda probada.** La «toma de conocimiento» del programa es abrir la página. No hay remisión al CPHS del programa ni de la documentación preventiva. La MIPER sí tiene acuses, pero como documento aparte («MIPER-DIF»), sin vínculo con la versión sellada (PRG-04, RIE-08, RIE-13, GOB-09, CTL-10).
6. **Referencias obsoletas.** «ODI» (INC-08, PER-06, GOB-08, CTL-13), «DS 40» (CTL-13) y «DS 54» (CTL-12). Hay que corregirlas en código y en las plantillas ya sembradas.
7. **Enfoque de género.** Ningún formulario escribe el sexo de las personas de un incidente (INC-05; FR-26). La MIPER sólo cuenta F/M/otro (RIE-06), la paridad del CPHS no se verifica (CTL-04) y los registros no se pueden separar por sexo (GOB-06).
8. **Segregación sin decir quién sigue.** Nadie aprueba lo propio, y eso está bien. Pero la pantalla no dice quién debe aprobar, y en una faena con un solo prevencionista el ciclo no se cierra (FR-08, FR-15, FR-20, FR-27; GOB-15, PRG-12). FR-09 muestra que 53 actividades sin rol ejecutor bloquean el envío del programa. Es la explicación más probable de que el PDTP 2026 siga en borrador en producción (AF PDTP-00).
9. **Jerga interna y códigos crudos** (regla A6 del repo): «reconciled», «FATAL_DT», «motor», «membresía», «N°63», «DO-48», `incendio_estructural` (INC-11, INC-12, PRG-19 a PRG-21, RIE-26 a RIE-28, GOB-19, GOB-21, CTL-21, CTL-22, CTL-27, PER-24).
10. **Móvil.** La captura de inspecciones, la entrega de EPP y el acta funcionan bien a 390 px (CTL, PER-26). Las tablas de documentación, higiene, calendario CGRD, reporte del programa, integrantes del CPHS y permisos se cortan sin aviso de que hay más (GOB-18, RIE-29, RIE-30, PRG-23, CTL-23, CTL-24, PER-18).

## 7. Hallazgos críticos

Cada uno tiene su detalle, con `archivo:línea`, en el anexo de su grupo.

**INC-01 · El reporte de un accidente grave o fatal no guía el aviso a la Inspección del Trabajo ni a la SEREMI.** Art. 76 Ley 16.744; Compendio SUSESO [LEY][SUSESO/OAL].
- *Hoy:* al elegir «Grave» aparece «suspende la operación y documenta las medidas inmediatas». No hay teléfono, organismo, datos que dar ni instrucción de evacuar. En la ficha del grave sembrado (EV-2026-0010), los avisos de las 11:10 y las 11:18 sólo se pudieron dejar escritos en el campo de evidencia, porque no hay campos para la hora real, el medio ni quién atendió.
- *Debería:* una tarjeta de emergencia en el reporte y en la ficha con cuatro pasos (detener y evacuar; llamar al 600 42 000 22 con los datos a mano; avisar al mandante; no reanudar sin autorización) y un registro de cada aviso con hora, medio y quién atendió.
- *Evidencia:* [reporte](evidencia/desktop-prevencion-incidentes-reportar.png), [ficha del grave](evidencia/desktop-prevencion-incidentes-grave.png).

**INC-02 · Un accidente grave sin lesión aparente no se detecta.** Compendio SUSESO [SUSESO/OAL].
- *Hoy:* la gravedad es una lista de lesiones. Una caída de más de 1,8 m «sin lesión conocida» pasa como incidente peligroso, sin suspensión ni avisos. El incidente de la pluma cerca de la línea eléctrica (EV-2026-0007) sigue «Reportado», con potencial fatal y sin alerta.
- *Debería:* cuatro preguntas en el reporte (caída de más de 1,8 m, rescate o reanimación, amputación, varias personas afectadas) que, si se marcan, conviertan el evento en grave.
- *Evidencia:* [reporte](evidencia/desktop-prevencion-incidentes-reportar.png).

**INC-03 · Un reporte grave sin conexión no dice que hay que llamar.** Art. 76 Ley 16.744; art. 71 b) DS 101 [LEY].
- *Hoy:* la pantalla sin conexión dice que el reporte «se envía cuando abras la aplicación con conexión». En faena, sin señal es el caso típico.
- *Debería:* antes de guardar un grave, dos botones de llamada (`tel:`, funcionan sin datos), el texto «Guardar no reemplaza el aviso» y el registro de esa llamada en la cola.
- *Evidencia:* [pantalla sin conexión, teléfono](evidencia/mobile-prevencion-incidentes-re20-offline.png).

**RIE-01 · «Riesgos completos 210/210» se lee como MIPER completa.** Art. 7 DS 44; FUF 2-3 [LEY]. Es la 2.ª materia más sancionada.
- *Hoy:* la tarjeta verde mide que cada fila tenga sus campos. En la MIPER de Mininco, las 37 tareas figuran «Completa» sin izaje, pese al «Patio de maniobras de grúa» del plano, y sin calor, UV, psicosocial ni violencia.
- *Debería:* renombrarla «Datos completos» y agregar una tarjeta de cobertura con cuatro preguntas: qué puestos de la nómina quedaron sin riesgos, qué factores del art. 7 faltan, qué actividades propias de Chome no tienen tarea y qué accidentes del período no tienen riesgo vinculado.
- *Evidencia:* [inicio de la MIPER](evidencia/desktop-prevencion-miper-detalle-mininco-re04-tab-inicio.png).

**PRG-01 · El programa se activa sin vínculo entre los riesgos de la MIPER y sus medidas.** Art. 8 inc. 1; FUF 10 a-c [LEY].
- *Hoy:* «Actividades con fuente 0/87», «Sin origen 87» y aun así el programa está «Activo». La compuerta de activación revisa ejecutores y carpeta legal, no la cobertura.
- *Debería:* bloque «Cobertura de la MIPER vigente» en la ficha del programa y compuerta al enviar y activar: todo riesgo Importante o Intolerable con medida, plazo y responsable.
- *Evidencia:* [cobertura](evidencia/desktop-prevencion-pdtp-cobertura.png).

**PRG-02 · La aprobación del programa no la da el representante legal.** Art. 8 inc. 3; FUF 9 [LEY].
- *Hoy:* los pasos son «Revisión técnica JDPR» y «Aprobación Legal y RRHH». Ninguna pantalla nombra al representante legal.
- *Debería:* paso final del representante legal con nombre, cargo y fecha, o una declaración verificable de que Legal y RRHH firma en esa calidad. El flujo ya es configurable (`replacePdtpApprovalSteps`).
- *Evidencia:* [ficha del programa](evidencia/desktop-prevencion-pdtp-detalle-v2-cabrero.png).

**PER-01 · La información de riesgos del art. 15 no queda registrada por persona, puesto ni contenido.** Art. 15; FUF 21-22 [LEY]. Es la materia más sancionada (156 casos).
- *Hoy:* una casilla «Inducción IRL» en el acta de trabajador nuevo y un archivo por faena.
- *Debería:* un registro en la ficha de la persona con fecha, motivo, puesto, quién informa y los cuatro contenidos del art. 15 (lugar, riesgos y medidas del puesto según la MIPER vigente, PTS y sustancias con HDS), ligado a la versión de la MIPER.
- *Evidencia:* [acta de trabajador nuevo](evidencia/desktop-prevencion-detalle.png).

**PER-02 · La persona trabajadora no firma.** Checklist 7.9 ítem 4; art. 72 DS 44 [LEY].
- *Hoy:* el acta dice «Firmas requeridas (en acta impresa)», sólo de supervisor y prevencionista, y el cierre no guarda firmas.
- *Debería:* firma de la persona y de quien informa capturada en la app, reutilizando el captador de Inspecciones, e impedir el cierre sin ellas.
- *Evidencia:* [acta](evidencia/desktop-prevencion-detalle.png).

**PER-03 · El curso de 8 horas del art. 16 no tiene soporte.** Art. 16; FUF 23-24 [LEY]; Res. Ex. 1.117/2026 [GUÍA], vigente desde el 01-11-2026.
- *Hoy:* ni el art. 16, ni las 8 horas, ni la resolución aparecen en el código. El registro de asistentes por persona se retiró en septiembre.
- *Debería:* curso por persona con los 7 temas, horas (bloquear menos de 8), módulos con fecha en 3 meses como máximo, facilitador con RUN y título, certificado y vencimiento a 2 años con alerta.
- *Evidencia:* [capacitación](evidencia/desktop-prevencion-capacitacion.png).

**GOB-01 · El checklist del RIOHS declara «100 %» sin el protocolo de acoso y violencia ni alcohol y drogas.** Arts. 58-60 DS 44; arts. 153-154 CT [LEY]. Es la 3.ª materia más sancionada.
- *Hoy:* `RIOHS_SECTIONS` tiene 12 capítulos; faltan las letras i) y j) del art. 58 N°2 y el N°12 del art. 154 CT. Con los 12 marcados, la tarjeta dice «100 % declarado» y deja publicar.
- *Debería:* agregar esos ítems como obligatorios, más el de alcohol y drogas si hay control, decir «contenido mínimo declarado» en vez de «cumple» y pedir la página donde está cada ítem.
- *Evidencia:* sólo en el código (`lib/prevention/riohs.ts:23-95`); la siembra no incluyó un RIOHS.

**CTL-01 · El izaje no tiene ningún flujo de control.** Art. 184 CT; art. 10 DS 44 [LEY]; plan de izaje [MANDANTE/BP]. La skill clasifica el izaje sin control como crítico.
- *Hoy:* de las 17 plantillas de inspección, ninguna es de grúa, alzahombre, horquilla ni accesorios. No existe plan de izaje y los tipos de permiso no se siembran.
- *Debería:* chequeos preuso de cada equipo con «no operar» por ítem, permiso de izaje con plan (peso, radio, tabla de carga, % de utilización, viento, líneas eléctricas, señalero) y certificación con vencimiento del equipo y de cada accesorio.
- *Evidencia:* [plantillas de inspección](evidencia/desktop-prevencion-inspecciones-plantillas.png).

## 8. Hallazgos mayores

| ID | Grupo | Hallazgo |
|---|---|---|
| GOB-02 | Gobierno, documentos y registros | No se registra el trámite del RIOHS ante la DT ni la consulta previa de 30 días y 10 días |
| GOB-03 | Gobierno, documentos y registros | La constancia de entrega del RIOHS acepta exenciones en lote con motivo libre y sin archivo |
| GOB-04 | Gobierno, documentos y registros | No hay registro del experto en prevención ni del Departamento de Prevención |
| GOB-05 | Gobierno, documentos y registros | La «carpeta para fiscalización o mandante» no se arma con un clic y sólo cubre cinco tipos |
| GOB-06 | Gobierno, documentos y registros | Los registros y estadísticas del art. 73-74 quedan incompletos en pantalla y en el Excel |
| GOB-07 | Gobierno, documentos y registros | Ley Karin: sin canal de denuncia, sin reloj de investigación y sin pantalla; los casos reservados sólo existen como API |
| GOB-08 | Gobierno, documentos y registros | Referencia obsoleta «ODI» en la taxonomía documental |
| GOB-09 | Gobierno, documentos y registros | La documentación preventiva no se registra como entregada al CPHS |
| GOB-24 | Gobierno, documentos y registros | El PTS no pide acuse ni evaluación de comprensión, y su entrega no queda como parte del art. 15 |
| GOB-25 | Gobierno, documentos y registros | Un PTS no puede declarar los riesgos de la MIPER que controla; la N°43 se acredita con cualquier PTS publicado |
| GOB-26 | Gobierno, documentos y registros | El PTS no estructura EPP, emergencias de la tarea, sustancias ni manual del fabricante |
| RIE-02 | MIPER, mapa y emergencias | El puesto no es la unidad de la matriz |
| RIE-03 | MIPER, mapa y emergencias | Los riesgos Importantes no exigen vínculo al programa y el KPI «críticos sin control» solo cuenta Intolerables |
| RIE-04 | MIPER, mapa y emergencias | No se registra el riesgo residual ni se vigila la jerarquía de controles |
| RIE-05 | MIPER, mapa y emergencias | La metodología no cita la guía ISP vigente ni el código ISP del riesgo |
| RIE-06 | MIPER, mapa y emergencias | Enfoque de género y personas especialmente sensibles: casi sin soporte |
| RIE-07 | MIPER, mapa y emergencias | Catálogo de factores genérico: sin violencia externa, calor, UV ni plantilla de riesgos de Chome |
| RIE-10 | MIPER, mapa y emergencias | El mapa de riesgos es una imagen con puntos de color: sin leyenda, símbolos, fecha ni cobertura |
| RIE-12 | MIPER, mapa y emergencias | El plan de emergencia se aprueba con 1 escenario y 1 rol, sin los escenarios mínimos de Chome ni cruce con la MIPER |
| RIE-15 | MIPER, mapa y emergencias | Sin flujo de riesgo grave e inminente en este grupo |
| RIE-16 | MIPER, mapa y emergencias | Calor (art. 98 bis DS 594): ni plan, ni alerta diaria, ni escenario, ni evaluación |
| RIE-17 | MIPER, mapa y emergencias | Sustancias peligrosas y lodos sanitarios: sin soporte en la plataforma |
| RIE-18 | MIPER, mapa y emergencias | Nivel de acción 50 % del límite por defecto, también para ruido en dB(A) |
| RIE-19 | MIPER, mapa y emergencias | Vigilancia de la salud: sin solicitud al organismo administrador, tiempo trabajado ni traslado de puesto |
| PRG-03 | Programa preventivo | Nada garantiza que el programa incluya alcohol y drogas, vida saludable y conducción |
| PRG-04 | Programa preventivo | Difusión previa y remisión al CPHS no son verificables |
| PRG-05 | Programa preventivo | No existe la evaluación anual de eficacia del programa |
| PRG-06 | Programa preventivo | El informe mensual del experto (art. 52 N°15) no se reconoce ni llega al CPHS |
| PRG-07 | Programa preventivo | El plazo de 30 días vive escondido y se cierra con un solo vínculo |
| PRG-08 | Programa preventivo | Hay dos «programas» y el menú los confunde |
| PRG-09 | Programa preventivo | El control de alcohol no registra consentimiento, método ni reglamento |
| PRG-10 | Programa preventivo | «Constancias» mide «meses atrasados» contando semanas |
| PRG-11 | Programa preventivo | El programa activo muestra «hechos sin acreditar» y no dice cómo corregirlos |
| PRG-12 | Programa preventivo | La difusión y el cumplimiento del programa por faena se miden sobre «aprobadas» sin avisar quién aprueba |
| PER-04 | Personas | La capacitación se marca «hecha» sin nómina, facilitador, duración ni fecha real |
| PER-05 | Personas | No se puede probar que la información de riesgos se entregó «antes de iniciar labores» ni ante cambios |
| PER-06 | Personas | Referencias obsoletas a «ODI» y «obligación de informar» |
| PER-07 | Personas | Los puestos de la acta cubren 3 cargos y no se enlazan con los puestos de la MIPER |
| PER-08 | Personas | El requisito de EPP por cargo depende de texto exacto, no enlaza el peligro de la MIPER y no se aplica en ninguna asignación |
| PER-09 | Personas | La entrega de EPP no muestra marca, modelo ni certificación, y la firma de la persona es opcional |
| PER-10 | Personas | La capacitación de EPP (1 h) se da por acreditada con una casilla de la acta o un archivo por faena |
| PER-11 | Personas | No hay una vista de la persona que reúna información de riesgos, curso, capacitación y EPP |
| PER-12 | Personas | No hay carpeta de habilitación por trabajador ni vista de licencia y documentos de ingreso |
| PER-13 | Personas | Las evaluaciones sólo listan personas que ya tienen una acta: no hay cola de quién falta |
| INC-04 | Incidentes y coordinación | La hora de cada aviso se fija «ahora» y no se puede declarar el aviso ya hecho |
| INC-05 | Incidentes y coordinación | Las personas del incidente no llevan sexo ni vínculo al padrón, así que las tasas por sexo quedan vacías |
| INC-07 | Incidentes y coordinación | No hay etapa de DIEP ni de vigilancia de la salud |
| INC-08 | Incidentes y coordinación | «ODI» sigue en el expediente RE-20 y en su impreso |
| INC-09 | Incidentes y coordinación | Coordinación con mandante: no hay vínculo con DS 76 ni lista de lo que debe intercambiarse, y las fiscalizaciones no tienen plazo oficial |
| INC-10 | Incidentes y coordinación | La pantalla pública offline filtra datos de casos al equipo compartido |
| INC-11 | Incidentes y coordinación | Una CAPA muestra estados y datos en inglés crudo: «high», «reconciled», «pending», «created» |
| INC-22 | Incidentes y coordinación | Los carriles de aviso a DT y SEREMI nacen vencidos y un aviso a los 38 minutos queda «fuera de plazo» |
| INC-23 | Incidentes y coordinación | La suspensión de faena no tiene hora ni responsable, y el reinicio queda sin fecha visible |
| CTL-02 | Inspecciones, permisos y CPHS | «No operar» llega tarde y sin responsable en terreno |
| CTL-03 | Inspecciones, permisos y CPHS | El chequeo diario del equipo se transcribe después, no se hace antes de operar |
| CTL-04 | Inspecciones, permisos y CPHS | Paridad de género del art. 29 no se verifica y la certificación igual dice «Cumple» |
| CTL-05 | Inspecciones, permisos y CPHS | Registro del acta ante la DT: sin plazo de 15 días hábiles, sin alerta y fuera del módulo |
| CTL-06 | Inspecciones, permisos y CPHS | La constitución del comité no registra la elección |
| CTL-07 | Inspecciones, permisos y CPHS | Curso de orientación: se «declara» a mano y puede marcarse cumplido sin evidencia real |
| CTL-09 | Inspecciones, permisos y CPHS | El acta y los acuerdos no se pueden consultar, imprimir ni entregar por escrito |
| CTL-10 | Inspecciones, permisos y CPHS | Documentación preventiva entregada al CPHS: no hay cómo acreditarla |
| CTL-11 | Inspecciones, permisos y CPHS | Funciones del art. 47 (incluida negligencia inexcusable) no tienen soporte visible |
| CTL-12 | Inspecciones, permisos y CPHS | Referencia obsoleta «DS 54» visible en el programa del comité |
| CTL-13 | Inspecciones, permisos y CPHS | «DS 40» y «ODI» en las plantillas de inspección |
| CTL-14 | Inspecciones, permisos y CPHS | El permiso no se amarra a la MIPER ni al PTS |
| CTL-15 | Inspecciones, permisos y CPHS | Tipos de permiso sin plantilla: altura, caliente, espacio confinado, bloqueo parten vacíos |

Los hallazgos menores y las observaciones, incluidos los de usabilidad y móvil, están en los anexos por grupo.

## 9. Defectos confirmados, cobertura y avisos de automatización

La mayoría de los hallazgos son brechas: algo que la norma pide y la app no tiene. Aparte de eso, hay comportamientos incorrectos que quedaron a la vista en las capturas o en el código. Esta sección los separa con las categorías de `qa/AGENTS.md`.

**Defectos de producto confirmados** (con evidencia en captura o en código):
- INC-22: los avisos a la DT y la SEREMI nacen vencidos. En la ficha del grave, avisos hechos a los 38 y 46 minutos aparecen como «Atraso/escalamiento conservado».
- PRG-10: «Constancias» cuenta semanas como meses y muestra «atrasada 23 meses» en un programa de 2026.
- INC-10: la pantalla pública sin conexión muestra borradores de investigación del último usuario del equipo (ya en AF INC-12).
- GOB-16: la vista previa de un documento muestra un JSON de error en bruto.
- PER-14: un acta puede quedar «Cerrado, 0 de 27 respondidos, apto».
- FR-22, FR-29 y FR-30: el PPA ignora la fecha informada y usa la hora actual; una CAPA con id repetido falla con un «Failed query» crudo; un reporte fallido deja un hueco en el folio EV.

**Inconsistencias:**
- INC-18: «Sin atraso abierto» junto a «vencido hace 13 días» en la misma ficha.
- PRG-17: 82 contra 87 actividades entre pantallas del mismo programa.
- RIE-27 y PRG-27: «Matriz IPER», «Matriz de riesgos» y «MIPER» para lo mismo.
- PRG-08: dos «programas» distintos en el menú.

**Avisos de automatización** (no son defectos del producto):
- Algunos diálogos de la corrida original abren el lanzador de apps y no el formulario.
- 19 capturas quedaron truncadas por el tope de altura o por una tabla con scroll propio.

**Brechas de cobertura:**
- No se evaluó la vista por rol: todo se navegó como administrador.
- No se vio la parte cifrada de los incidentes.
- Licencias de conducir y jornada de choferes no se revisaron: el control de licencias vive fuera de `/prevencion`.
- Las pantallas fuera de `/prevencion` sólo se revisaron donde cruzan con este módulo.

**Errores de consola y de red:** el script registró las excepciones de JavaScript de cada vista y hubo 0 en las 192. No registró `console.error` ni respuestas de red fallidas, así que sobre eso no hay evidencia.

## 10. Fricciones que se vieron al sembrar

Los datos se cargaron por los servicios reales de la app, no por SQL, salvo donde se indica. Lo que costó cargar es también lo que le costará al prevencionista. Las fricciones completas, con `archivo:línea`, están en [fricciones-siembra.md](fricciones-siembra.md).

Las que más afectan el uso diario:

| FR | Qué pasa | Efecto para Prevención |
|---|---|---|
| FR-09 | El envío del programa 2026 se bloqueó por «53 actividades sin rol ejecutor» | En producción el PDTP 2026 sigue en borrador desde julio (AF PDTP-00). Esta compuerta es la causa más probable. Se destraba asignando ejecutores, no con código |
| FR-01 | El importador RE-04 deja vacíos el representante de la empresa, el Administrador de contrato y algunos plazos. El bloqueo aparece recién al enviar, como error | Una MIPER importada no se puede enviar a revisión sin adivinar qué falta |
| FR-08, FR-15, FR-20, FR-27 | Nadie aprueba lo propio y la pantalla no dice quién sí puede (ejecuciones, indicadores, plan de emergencia, revisión de calidad del RE-20) | Con un prevencionista por faena, el ciclo no se cierra |
| FR-16 | Capacitación exige el archivo antes de marcar «hecha» y ya no tiene nómina por persona | No hay prueba de quién asistió (PER-04) |
| FR-12, FR-13 | El EPP por cargo exige texto exacto («Mecánico» ≠ «Mecánico de taller») y alcance global para declararlo | Personas sin EPP quedan fuera de la brecha sin aviso |
| FR-14 | Las entregas de EPP retroactivas se limitan a 90 días | No se puede cargar el historial al arrancar |
| FR-18 | Sin MIPER vigente no se pueden ubicar marcadores en el mapa, y la pantalla no lo avisa | El mapa de Cabrero quedó vacío en la siembra |
| FR-19 | Programar inspecciones exige plantilla aprobada, y al empezar la siembra sólo 2 de 17 lo estaban | Primer uso bloqueado sin atajo |
| FR-21 | El programa del CPHS aprobado en diciembre deja enero a noviembre como «Atrasada» | Ruido permanente en el calendario (CTL-26) |
| FR-23, FR-24 | La suspensión de faena no tiene hora; los avisos a DT y SEREMI nacen vencidos porque su plazo es la hora de conocimiento | Todo aviso, incluso a los 38 minutos, queda «fuera de plazo» (se ve en la ficha del grave) |
| FR-26 | Convertir un reporte del buzón no admite personas | El evento queda fuera de los indicadores por sexo |

## 11. Hoja de ruta propuesta

El orden sigue la regla de prioridad del repo (integridad y seguridad antes que conveniencia) y el peso de cada materia en las fiscalizaciones. Cada fase se puede liberar por separado.

**Antes de tocar código (Prevención, esta semana)**
- Asignar ejecutor a las actividades que bloquean el envío del PDTP 2026 en producción (FR-09) y activarlo.
- Confirmar el organismo administrador, la dotación por faena y quién es el representante legal que aprueba el programa.
- Confirmar quién avisa a la Inspección del Trabajo y a la SEREMI ante un accidente grave, y por qué medio.

**Fase 0: textos y reglas sobre lo que ya existe (días, sin modelo de datos nuevo)**
- Reemplazar «ODI», «DS 40» y «DS 54» en código y en las plantillas sembradas (INC-08, PER-06, GOB-08, CTL-12, CTL-13).
- Tarjeta de emergencia con el 600 42 000 22, enlaces `tel:` y los datos que hay que dar, en el reporte, la ficha y la pantalla sin conexión (INC-01, INC-03). Preguntas de grave sin lesión en el reporte (INC-02).
- Trayecto fuera de los avisos a fiscalizadores (INC-06). Plazo de los carriles DT y SEREMI que no nazca vencido; hora y medio editables en cada aviso; hora de la suspensión (INC-04, INC-22, INC-23).
- Cambiar «Riesgos completos» por «Datos completos» y «100 % declarado» por «contenido mínimo declarado». Agregar las letras i) y j) del art. 58 N°2 al checklist del RIOHS (RIE-01, GOB-01).
- Exigir vínculo al programa también para los riesgos Importantes (RIE-03). Verificar la paridad del art. 29 antes de certificar el CPHS (CTL-04).
- Etiquetas en español en CAPA, avisos y escenarios (INC-11, INC-12, RIE-26).
- Exigir acuse de las personas trabajadoras en el tipo documental PTS, hoy `requiresAcknowledgment: false` (GOB-24).

**Fase 1: las tres materias más sancionadas (semanas)**
- Registro de información de riesgos del art. 15 por persona: puesto de la MIPER, cuatro contenidos, motivo, quién informa y firmas (PER-01, PER-02, PER-05, PER-07).
- Curso del art. 16 por persona según la Res. Ex. 1.117/2026, reponiendo el modelo de asistentes retirado (PER-03, PER-04).
- Tarjeta de cobertura de la MIPER y vista por puesto ligada a la nómina (RIE-01, RIE-02, RIE-07).
- Cobertura MIPER → programa en la ficha y como compuerta de activación; paso del representante legal; reloj de 30 días visible (PRG-01, PRG-02, PRG-07).
- RIOHS: ingreso en la DT, consulta de 30 y 10 días, constancia de entrega sin exenciones en lote (GOB-02, GOB-03).

**Fase 2: estructura, registros y difusión**
- Ley Karin con pantalla, canal, reloj de 30 días y derivación en 3 días (GOB-07).
- CPHS: elección, registro en la DT con 15 días hábiles, actas imprimibles, documentación entregada, reunión extraordinaria con gatillo y funciones del art. 47 (CTL-05 a CTL-11).
- Departamento y experto (GOB-04), informe mensual del art. 52 N°15 (PRG-06) y evaluación anual de eficacia del art. 14 (PRG-05).
- Difusión con acuse y remisión al CPHS del programa, la MIPER y los PTS; PTS ligado a los riesgos de la MIPER, con EPP, emergencias de la tarea y HDS (PRG-04, RIE-08, GOB-09, GOB-25, GOB-26).
- Sexo de las personas en incidentes y registros (INC-05, GOB-06); EPP con marca, modelo, certificación, firma y capacitación de 1 hora (PER-08 a PER-10).

**Fase 3: riesgos propios de Chome**
- Izaje: chequeos de equipos y accesorios, permiso con plan de izaje, certificaciones con vencimiento (CTL-01, CTL-15).
- Chequeo preuso antes de operar con «no operar» que avise en el momento (CTL-02, CTL-03).
- Calor del art. 98 bis (RIE-16), sustancias peligrosas y lodos (RIE-17), riesgo grave e inminente (RIE-15) y escenarios mínimos del plan de emergencia (RIE-12).

**En todas las fases:** tarjetas en vez de tablas anchas en móvil (patrón 10), lenguaje del prevencionista en vez de jerga interna (patrón 9) y, en cada cola de aprobación, decir quién puede aprobar (patrón 8).

## 12. Lo que está bien resuelto

Hay una base sólida para construir. Conviene no romperla al corregir:

- **MIPER:** escalas y bandas de la guía ISP exactas, nivel calculado y no tecleado, jerarquía de controles I-V, responsable y plazo obligatorios, versión sellada con huella y Excel por versión. El reloj de 30 días y el disparador anual se crean al sellar.
- **Incidentes:** DIAT con plazo de 24 horas visible y folio. Autorización de reinicio con organismo, folio, fecha y documento. Grave o fatal fuerza suspensión y medidas inmediatas. Cola sin conexión que no pierde lo tecleado. Acceso a datos reservados con propósito y auditoría, incluido el intento denegado.
- **Programa:** contenido aprobado bloqueado con huella SHA-256, cierres mensuales inmutables con reapertura motivada, RE-36 y expediente auditor exportables. La acreditación automática desde Inspecciones, Capacitación, EPP y Emergencias evita digitar dos veces. Agregar el paso del representante legal es un cambio pequeño (`replacePdtpApprovalSteps`).
- **Inspecciones y permisos:** captura en el teléfono con botones de 44 px, autoguardado y cola sin conexión. Un hallazgo alto exige CAPA y crea la OT correctiva si es un equipo de flota. El permiso no se activa sin controles verificados, energía cero, mediciones calibradas y acuse de la cuadrilla, y se suspende solo al vencer.
- **CPHS:** quórum por representación, acuerdos con plazo que nacen como CAPA, recordatorios de mandato, alerta por faena con más de 25 personas sin comité.
- **EPP:** la brecha cruza la dotación, el requisito y las entregas reales de Bodega, excluye las anuladas y exporta a Excel.
- **Indicadores y registros:** fórmula versionada, días cargo, casos provisionales que impiden cerrar, Excel con huella. Higiene informa «no comparable» cuando falta el límite, nunca «cumple».
- **Privacidad:** derechos del titular con plazos y trazabilidad de accesos sin exponer contenido clínico.

## 13. No verificado y preguntas para Prevención

**Datos de Chome que faltan** (cambian la severidad de algunos hallazgos):
- Dotación por faena y total, que define CPHS, Delegado, Departamento y régimen simplificado. Organismo administrador y cotización adicional.
- Quién es el representante legal que aprueba el programa (PRG-02). Si «Legal y RRHH» ejerce esa representación, basta con declararlo.
- Si el izaje, el chequeo preuso y el control de alcohol y drogas se llevan hoy en papel (CTL-01, CTL-03, PRG-09).
- Si hay transporte de sustancias peligrosas o de lodos en curso (RIE-17).

**Normativa que la skill no respalda o marca «No verificado»:**
- Artículo exacto del DS 44 sobre medidas prescritas por fiscalizadores (INC-09). Contenido de los arts. 29, 46 y 47 más allá de lo que resume la skill (CTL-04, CTL-10, CTL-11). Tratamiento del fuero de los integrantes del CPHS (CTL-28).
- Fuente de los protocolos MINSAL citados en Higiene, nivel de acción de PREXOR y símbolos de la Res. Ex. 129/2025 (RIE-18, RIE-20).
- NCh de izaje, certificación de grúas fuera de minería y equivalencia de licencias por equipo (skill §11).
- Evaluación psicosocial CEAL-SM: universo y periodicidad, a confirmar con el organismo administrador.
- La skill no cubre la ley de protección de datos personales (GOB-17).

**Lo que la revisión no alcanzó a ver:**
- Parte sensible cifrada de los incidentes (lesión, declaraciones reservadas): la base de capturas no tiene la llave de cifrado.
- Varios diálogos de la corrida original abren el lanzador de apps (⊞) y no el formulario. Los de «Marcar hecha» en Capacitación y Campañas se evaluaron por código (PER-25).
- Licencias de conducir y jornada de choferes (fila 32): no se evaluaron en pantalla.
- Pantallas fuera de `/prevencion` que tocan la norma: Bodega (entregas de EPP con firma), Talana (dotación) y el reporte público `/reportar-incidente`. Sólo se revisaron donde cruzan con Prevención.

## 14. Método, alcance y reproducción

**Alcance.** Las 96 rutas de `/prevencion` revisadas son las 77 del manifiesto de `scripts/capture-all-routes.ts`, 13 variantes para ver la misma pantalla con datos de otra faena o de otro programa, y 6 fichas de incidentes sembrados. Cada ruta se capturó en dos tamaños: escritorio a 1920×1080 y teléfono a 390×844, con emulación móvil. Se capturaron 192 vistas, 62 pestañas y 263 diálogos. Todo se navegó con la cuenta de auditoría, que tiene todos los permisos, así que **no se evaluó lo que ve cada rol** (prevencionista de faena, supervisor, mecánico).

**Datos.** Se usó una copia desechable de la base de capturas (`bodega_capture_e2e`), no producción. La siembra se hizo, en lo posible, por los servicios reales de la app:
- dotación con cargos y sexo, cargada por SQL;
- dos MIPER con el importador del formato RE-04 (`scripts/importar-miper-re04.ts`): Mininco vigente, con 210 riesgos en 37 tareas, y Cabrero en revisión técnica;
- el PDTP 2026 con su catálogo de 87 actividades, cargado con `scripts/bootstrap-pdtp-2026.ts` y activado por el ciclo completo de firmas;
- ejecuciones y cierres;
- CPHS con sesiones y certificación, inspecciones, permisos, EPP, capacitación, indicadores, mapa, planes de emergencia y simulacros, y PPA;
- nueve incidentes de distinta gravedad, entre ellos un grave, uno de trayecto y una presunta enfermedad profesional, con sus CAPA.

Los vacíos que quedan son legítimos: Oficina Central sin MIPER, Cabrero sin plano (la regla exige MIPER vigente), la papelera documental vacía y la parte cifrada de los incidentes.

**Capturas.** Son de página completa. La app hace scroll dentro de su propio contenedor, así que el script agranda la ventana hasta mostrar todo el contenido, con un tope de 7.000 px en escritorio y 9.000 px en teléfono. Hay 19 capturas marcadas como truncadas en `index.json`: superan ese tope o tienen una tabla con scroll propio. Lo que queda fuera se evaluó en el código. Los diálogos vienen de la corrida original sobre la base sin enriquecer, y algunos muestran el lanzador de apps en vez del formulario.

**Análisis.** Seis subagentes revisaron un grupo cada uno: GOB, RIE, PRG, PER, INC y CTL. Todos tuvieron el mismo encargo: el marco de la skill `/prevencion` (corte 30-11-2026, etiquetas de origen, severidades y regla de no inventar normas), las capturas, el código y la auditoría funcional del 2026-11-30. Trabajaron en dos rondas. En la primera las capturas eran del tamaño de la ventana; en la segunda, de página completa, ya con los incidentes sembrados. Algunos puntos se verificaron directamente en el código: el tipo documental MIPER-DIF, el PTS sin acuse y las rutas de las fricciones.

**Reproducción.**

```bash
# 1. Base desechable (receta completa en la memoria del proyecto «capturas-prevencion-con-datos»)
createdb -h 127.0.0.1 -p 55432 -U postgres -T bodega_capture_prev bodega_capture_e2e
# 2. Build y servidor contra esa base
npm run build
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/bodega_capture_e2e \
  AUTH_SECRET=route-screenshot-audit-secret SMTP_DISABLED=true RESEND_API_KEY= \
  npx next start --hostname 127.0.0.1 --port 3131
# 3. Capturas: script de Playwright con dos tamaños, página completa y pestañas (no versionado;
#    se describe arriba). Las capturas quedan en audit/screenshots/prevencion-2026-12-09/,
#    que está en .gitignore. Las citadas en este informe se copiaron a evidencia/.
```

## Anexos

- [grupos/GOB.md](grupos/GOB.md): gobierno, documentos, RIOHS, Departamento, registros y estadísticas, Ley Karin.
- [grupos/RIE.md](grupos/RIE.md): MIPER, mapa de riesgos, emergencias, higiene y vigilancia.
- [grupos/PRG.md](grupos/PRG.md): programa de trabajo preventivo (PDTP), cumplimiento, constancias y alcotest.
- [grupos/PER.md](grupos/PER.md): personas: información de riesgos, capacitación, EPP y ficha del trabajador.
- [grupos/INC.md](grupos/INC.md): incidentes, investigación RE-20, CAPA y coordinación con mandantes.
- [grupos/CTL.md](grupos/CTL.md): inspecciones, permisos de trabajo y CPHS.
- [fricciones-siembra.md](fricciones-siembra.md): FR-01 a FR-30.
- [evidencia/](evidencia/): capturas citadas en este informe.
