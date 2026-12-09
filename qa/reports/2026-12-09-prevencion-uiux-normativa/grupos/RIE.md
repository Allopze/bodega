> Anexo del informe [Prevención: lo que hay hoy y lo que debería haber](../README.md). Las capturas citadas por nombre están en `audit/screenshots/prevencion-2026-12-09/` (no versionado; ver §14 del informe) y las principales se copiaron a [evidencia/](../evidencia/).

# RIE — Identificación y control de riesgos, emergencias e higiene

Nota de método. Capturas de página completa (ronda de actualización 2026-12-09). Las cifras de cumplimiento vienen de una siembra en minutos; no se concluye nada sobre el nivel real de cumplimiento de Chome. Fuentes normativas: skill de Prevención (corte 30-11-2026), secciones 2, 5, 6, 7.3, 7.5, 7.12, 7.19, 7.20, 7.22 y 8.

## Pantallas revisadas
| Pantalla (ruta) | Capturas vistas | Qué es hoy (1 línea) |
|---|---|---|
| `/prevencion/miper` (portada) | desktop/mobile `prevencion-miper`, modal `crear-matriz` | Portafolio por faena: estado, barras por nivel, KPI «Riesgos críticos sin control», crear en plataforma o importar RE-04 desde Excel. |
| `/prevencion/miper/[id]` (pestañas Inicio, Riesgos, Plan de medidas, Revisión, Historial) | `miper-detalle-mininco-re04` (+5 pestañas, desktop y mobile), `miper-detalle-cabrero-re04` (+5), `miper-detalle` legacy (+5) y modal | Espacio de trabajo de la MIPER RE-04: matriz actividad → tarea → riesgo, mapa de calor P×C, plan de medidas, flujo técnica → Legal/RRHH → vigente, versiones sellada con Excel. Mininco = importada y vigente v1; Cabrero = en revisión técnica (46 Importantes); legacy = solo lectura, 1 riesgo. |
| `/prevencion/miper/controles/[id]` | `miper-control`, modal `verificar-control` (desktop/mobile) | Verificación de una medida de control («Control crítico», evidencia como referencia de texto). |
| `/prevencion/miper/factores` | `miper-factores`, modal `nuevo-factor` | Catálogo de 11 factores de riesgo (Locativo… Tránsito). |
| `/prevencion/cgrd` | `cgrd`, modales `agregar-integrante`, `trigger-0` (desktop/mobile) | Comité de Gestión de Riesgos de Desastres: constitución, integrantes, actas, matriz GRD de amenazas. |
| `/prevencion/cgrd/mapa` | `cgrd-mapa`, `cgrd-mapa-mininco`, modal `cargar-plano` (desktop/mobile) | Plano de planta por faena con marcadores ligados a peligros de la MIPER publicada. Cabrero sin plano; Mininco con 8 marcadores. |
| `/prevencion/emergencias` (+ pestaña Simulacros) | `emergencias`, `emergencias-tab-simulacros`, modal `nuevo-plan` | Planes por faena, calendario de simulacros del programa, inventario de emergencia. |
| `/prevencion/emergencias/[planId]` | `plan-detalle` (Mininco), `plan-cabrero`, modales `agregar-escenario`, `acreditaci-n-pdtp`, `archivar-plan` | Plan aprobado: escenarios, organigrama, recursos, contactos, simulacros. |
| `/prevencion/higiene` (Grupos, Vigilancia, Programa y protocolos, Panel anonimizado) | `higiene`, 3 pestañas, modal `nuevo` | Agentes con límite, GES, mediciones, programas de vigilancia, protocolos MINSAL por faena. |
| `/prevencion/higiene/grupos/[groupId]` y `/programas/[programId]` | `grupo-detalle`, `programa-detalle` y sus modales | Ficha del GES (integrantes, mediciones) y del programa (ciclos de control, resultado). |

Todas las capturas del grupo cargaron; ninguna salió vacía. `index.json` no marca errores de cliente en estas rutas.

## Matriz normativa: hoy vs debería
| Requisito | Fuente [etiqueta] | Hoy en la app (pantalla/evidencia) | Estado | Debería haber |
|---|---|---|---|---|
| 7.3-1 Cubre todos los procesos, tareas y puestos; el puesto es la unidad mínima | Art. 7 inc. 1 DS 44; FUF 2 [LEY] | Estructura Actividad → Tarea → Riesgo; «puesto» es un texto por riesgo (`identification-step.tsx:67-70`), una sola persona/puesto por fila; en la lista se ve «SUPERVISOR y 1 puesto más». Sin catálogo de puestos ni cruce con los cargos de la nómina. | Parcial | Vista «Por puesto», catálogo de puestos ligado a cargos de la nómina y alerta de puestos sin riesgos (RIE-02). |
| 7.3-2 Ergonómicos, psicosociales, violencia y acoso, accidentes y EP ocurridos, vigilancia, enfoque de género | Art. 7 inc. 2; FUF 3 [LEY] | Existe el factor «Psicosocial» y «Ergonómico» (migración 0344); nada obliga ni sugiere violencia externa, accidentes ocurridos o riesgos de vigilancia; el enfoque de género se reduce a 3 contadores de expuestos. | Parcial | Chequeo de cobertura y campos de género/sensibles (RIE-01, RIE-06, RIE-07). |
| 7.3-3 Peligros por puesto con características de las personas, evaluación, nivel, medidas preventivas, de control y de emergencia | Art. 7 inc. 3; FUF 5 [LEY] | Peligro, riesgo, daño probable, P, C, nivel, medidas (jerarquía, responsable, plazo). Sin campo de «medida de emergencia» ni «características de las personas expuestas». | Parcial | Campo «medida de emergencia» y «personas sensibles» por riesgo (RIE-06). |
| 7.3-4 Probabilidad × consecuencia con Guía ISP (1-2-4; ≤2 Tolerable, 4 Moderado, 8 Importante, 16 Intolerable) | Art. 7 inc. 4-5 [LEY]; Guía ISP Res. Ex. E668/2025 [GUÍA] | Escalas 1-2-4 y bandas exactas (`methodology.ts:34-64`, mapa de calor del Inicio). La metodología se atribuye al «formato RE-04 CHOME / Biodiversa», sin cita de la Res. Ex. E668/2025; sin separar seguridad, higiénicos y emergencias. | Parcial | Citar la guía vigente en la metodología y el Excel; clasificar por tipo de riesgo (RIE-05). |
| 7.3-5 Riesgos altos con medidas adicionales de control y emergencia | Art. 7 [LEY] | Importante/Intolerable exige ≥1 medida con responsable y plazo (`completeness.ts:55-62`). Para Intolerable exige vínculo al programa; para Importante no. | Parcial | Vínculo obligatorio también para Importante (RIE-03). |
| 7.3-6 Jerarquía de controles; EPP solo para el riesgo residual | Arts. 9 y 12 DS 44; FUF 13 [LEY] | Cada medida lleva tipo I-V (`control-fields.tsx:92`, valor por defecto «IV administrativo»). El importador sugiere el tipo por palabras clave. No hay riesgo residual editable ni indicador «Importante controlado solo con EPP/administrativo». | Parcial | Indicador y regla blanda de jerarquía; evaluación residual (RIE-04). |
| 7.3-7 Condiciones previsibles y personas especialmente sensibles | Arts. 7 y 11 [LEY] | No existe campo ni etiqueta. | No cubre | Campo y filtro «personas sensibles» (RIE-06). |
| 7.3-8 Campos Guía ISP: proceso, puesto, tarea (rutinaria/no), lugar, n.° personas e identidad sexogenérica, peligro, riesgo con código ISP (Anexo 3), P, C, VEP, nivel, medidas | Guía ISP Anexos 3, 6 y 7 [GUÍA] | Tiene actividad, tarea, puesto, rutinaria, lugar, F/M/otro, peligro, riesgo, P, C, magnitud, nivel. Falta código ISP del riesgo; el «factor» es un catálogo propio de 11 ítems. | Parcial | Columna «código ISP» (RIE-05). |
| 7.3-9 Fecha de elaboración y revisión (anual y ante cambios) | Art. 7 inc. final; FUF 6 [LEY] | Fechas de elaboración/actualización en la ficha; el backend fija `reviewDueAt` a 365 días y crea el disparador anual (`workflow.ts:274-297`). La pantalla no muestra «vigente hasta / próxima revisión». | Parcial | Mostrar vigencia y fecha de revisión (RIE-09). |
| 7.3-10 Disponible en el lugar de trabajo; informada a trabajadores, CPHS, Delegado, sindicatos; conocida por la línea de mando | Art. 7; FUF 4 [LEY] | Solo «Participación y consulta» y «Evidencia de la consulta» como texto en la ficha. Difusión con acuses posible vía documento MIPER-DIF (Documentación), sin vínculo con la versión sellada; sin impresión/PDF (solo Excel). | Parcial | Enlazar MIPER-DIF a la versión y PDF imprimible (RIE-08). |
| 7.3-11 Hasta 25 trabajadores: autoevaluación del OAL | Art. 64 N°2; FUF 7 [LEY] | No aplica a las faenas del supuesto (≥ 25). | No verificable | Confirmar dotación por faena. |
| 7.3-12 Riesgos de Chome de la sección 5 presentes; calor y UV si hay trabajo exterior | Art. 7 [LEY] + sección 5 [BP] | Sin plantilla ni chequeo. Con la lista completa de Mininco (37 tareas, 16 actividades): hay conducción, chófer ampliroll (carretera, descarga de contenedores), carga y transporte de combustible, taller (soldador, corte, manejo manual de cargas, mantención a la intemperie), recolección y limpieza de camiones, visitas. No aparece ninguna tarea de izaje o grúa (aunque el plano muestra «Patio de maniobras de grúa»), alzahombre, horquilla, tolva, lodos, calor ni UV, ni tarea psicosocial o de violencia; los factores dentro de cada riesgo no son visibles en la lista. | Parcial | Chequeo de cobertura contra la tabla de la sección 5 (RIE-01). |
| 7.5 Mapa de riesgos: símbolos según la MIPER, actualizado con la matriz, en sitios visibles, metodología Res. Ex. 129/2025, con participación del CPHS | Arts. 62-63 DS 44 [LEY]; Res. Ex. 129/2025 [GUÍA]; FUF 53 | Imagen subida + puntos de color por nivel de riesgo, cada uno ligado a un peligro vigente (`risk-map-panel.tsx:150-175`). Sin leyenda, símbolos, fecha ni versión de la MIPER, sin impresión, sin registro del CPHS. | Parcial | RIE-10, RIE-11. |
| 7.12-1 Plan cubre emergencias internas y externas; mínimo Chome: incendio, sismo, incendio forestal, derrame, accidente en ruta, emergencia en faena del mandante, calor extremo | Art. 19 DS 44; FUF 27; art. 98 bis c) DS 594 [LEY] | Catálogo de 20 tipos (`emergency.ts:30-51`) con incendio, sismo, incendio forestal, derrame, volcamiento; sin calor extremo, sin accidente en ruta ni emergencia en faena del mandante como tipos. Aprobar exige solo ≥1 escenario y ≥1 rol (`emergency.ts:130-145`, `prevention-emergency.ts:417-421`). | Parcial | RIE-12. |
| 7.12-2 Mecanismos de actuación, evacuación y traslado de afectados; informado según art. 15 | Art. 19; art. 15 [LEY] | Procedimiento de texto libre por escenario; sin registro de difusión del plan. | Parcial | RIE-13. |
| 7.12-3 Guía aprobada (D. Ex. 2/2023 MINTRAB; Res. Ex. 1.280/2019); riesgo valorado con VEP | Art. 19 inc. 2 [GUÍA] | Metodología «ACCEDER del DO-41» (interna), sin VEP por escenario ni cita de las guías. | No cubre | RIE-12 (campo VEP y cita). |
| 7.12-4 Simulacro ≥ 1 vez al año, con informe y mejoras | Art. 19; FUF 28 [LEY] | Programar y completar (fecha, evidencia obligatoria, duración, tiempo de evacuación, resultado; «requiere mejora» deriva a CAPA). Calendario anual por faena. Sin participantes ni cumplimiento por faena (Oficina Central: 0). | Cubre (con brechas) | RIE-14. |
| 7.12-5 Revisión del plan y programa ante riesgo grave e inminente | Art. 19 inc. final [LEY] | El plan aprobado queda congelado; se cambia archivando y emitiendo otro. Sin disparador por riesgo grave e inminente. | No cubre | RIE-15. |
| 7.12-6 Procedimiento de riesgo grave e inminente: informar, suspender, evacuar, interrumpir labores | Art. 184 bis CT; art. 18 DS 44; FUF 26 [LEY] | No hay pantalla ni registro en este grupo; solo una casilla manual en la certificación CPHS (`certification-panel.tsx:99`). | No cubre | RIE-15. |
| 7.12-7 Coordinación con el mandante | Art. 20 DS 44; FUF 29 [LEY] | Contactos del plan admiten «mandante» (`plan-detail.tsx:709-717`); sin registro de intercambio de planes de emergencia. | Parcial | RIE-12. |
| 7.12-8 Extintores según arts. 45-48 DS 594 | DS 594 arts. 45-48 [LEY] | Inventario con agente, capacidad, ubicación o equipo, inspección y vencimiento (`emergency-resource-catalog.ts`). Sin potencial de extinción ni altura de montaje. | Parcial | RIE-12 (campos del extintor). |
| 7.19 HDS, etiquetado SGA, almacenamiento (DS 43), residuos peligrosos (DS 148), transporte (DS 298) | DS 57/2019; DS 43/2015; DS 148/2003; DS 298/1994 [LEY] | Búsqueda en `app/` y `lib/`: ninguna pantalla, tabla ni campo de HDS, número ONU, clase de lodo ni vehículo de sustancias peligrosas. | No cubre | RIE-17. |
| 7.20 Lodos sanitarios: clase de lodo, autorización sanitaria, vehículo estanco, riesgo biológico en MIPER | DS 4/2009 arts. 15-16 [LEY] | Mismo resultado: nada. Existe el factor «Biológico». | No cubre | RIE-17. |
| 7.22 Vigilancia ambiental y de la salud: puestos expuestos en programas según protocolos; solicitar incorporación al OAL; asistencia como tiempo trabajado; traslado de puesto | Arts. 67-69 DS 44; FUF 54-57 [LEY] | Catálogo de 8 protocolos MINSAL por faena con estado «Aplicable / No aplicable / Por evaluar», agentes con límite y nivel de acción, GES, mediciones, ciclos de control con «Citado/Asistió». Sin solicitud al OAL, sin tiempo trabajado, sin traslado. | Parcial | RIE-18, RIE-19, RIE-20. |
| 8 MIPER → programa ≤ 30 días | Art. 8 DS 44 [LEY] | Al sellar la versión se crea una obligación de 30 días (`workflow.ts:299-308`); no se ve en la MIPER. | Parcial | RIE-09. |
| 8 Cada Importante/Intolerable con medida, responsable y plazo en el programa | Arts. 7-8 [LEY] | Medida con responsable y plazo: sí. Actividad en el programa: solo Intolerable bloquea; el Inicio lo cuenta como dato («0 con actividad en el plan», Cabrero). | Parcial | RIE-03. |
| 8 Riesgos del mapa coinciden con la MIPER vigente | Art. 62 [LEY] | Los marcadores solo admiten peligros de la matriz publicada (`prevention-risk-map.ts:109-125`), pero 8 marcadores para 210 riesgos y sin aviso de desfase. | Parcial | RIE-10, RIE-11. |
| 8 Plan de emergencia cubre las emergencias de la MIPER (incluido calor) | Art. 19 [LEY] | Ningún vínculo MIPER ↔ plan. | No cubre | RIE-12. |

## Hallazgos (ordenados por severidad)

### RIE-01 · Crítico · «Riesgos completos 210/210» se lee como MIPER completa; no hay chequeo de cobertura
- **Pantalla:** `/prevencion/miper/[id]` Inicio y Riesgos · captura(s): `desktop-prevencion-miper-detalle-mininco-re04-tab-inicio.png`, `…-cabrero-re04-tab-inicio.png`, `mobile-…-tab-riesgos.png`
- **Requisito:** La MIPER debe considerar todos los procesos, tareas, puestos y todos los agentes y factores de riesgo (ergonómicos, psicosociales, violencia y acoso, calor y UV si hay trabajo exterior; riesgos de la sección 5). — **Fuente:** Art. 7 DS 44; FUF 2-3 [LEY]; sección 5 [BP]. «MIPER que no considera todos los agentes» es la 2.ª materia más sancionada (62 casos, sección 6.3).
- **Hoy:** El Inicio muestra «Riesgos completos 210/210 · Todos tienen los datos requeridos» y «Las 14 actividades tienen todos sus datos» con una marca verde. «Completo» significa que cada fila tiene sus campos (`completeness.ts:23-67`: actividad, tarea, puesto, factor, peligro, riesgo, daño, P, C, controlado). Con la lista completa de Mininco se confirma el riesgo: figuran 37 tareas «Completa» sin izaje/grúa pese al «Patio de maniobras de grúa» del plano, ni calor/UV, ni alzahombre o lodos. Ninguna regla compara contra los puestos reales de la faena, contra los riesgos de la sección 5 ni contra la presencia de factores psicosocial, ergonómico, violencia externa, calor o UV.
- **Debería:** Junto a «Riesgos completos», una segunda tarjeta «Cobertura de la MIPER» con cuatro filas verificables: (a) puestos de la nómina de la faena sin ningún riesgo; (b) factores del art. 7 sin ninguna fila (psicosocial, ergonómico, violencia y acoso, calor/UV); (c) actividades de la sección 5 declaradas por la faena (ampliroll/tolva, grúa, horquilla, alzahombre, taller/soldadura, sustancias peligrosas, lodos, planta de mandante) sin tarea asociada; (d) accidentes y EP del período sin riesgo vinculado. Mostrar «Faltan N» con enlace a crear la tarea con plantilla. Renombrar el rótulo actual a «Datos completos» para que no se lea como cumplimiento. Reutilizar `SummaryBar` y el patrón de `resumen-panel.tsx`.
- **Cruce:** ver MIPER-* de la auditoría funcional si existen; no coincide con un ID específico → «—».

### RIE-02 · Mayor · El puesto no es la unidad de la matriz
- **Pantalla:** `/prevencion/miper/[id]` Riesgos · captura(s): `desktop-prevencion-miper-detalle-mininco-re04-tab-riesgos.png`, `mobile-prevencion-miper-detalle-mininco-re04-tab-riesgos.png`
- **Requisito:** El puesto de trabajo es la unidad mínima; una matriz solo por actividad no cumple. — **Fuente:** Art. 7 inc. 1; FUF 2 [LEY]; Guía ISP Anexo 6 [GUÍA].
- **Hoy:** La navegación es «Por actividad» y «Lista de riesgos». El puesto es un `Combobox` de texto libre por riesgo (`identification-step.tsx:67-70`) con diccionario propio; la lista muestra «SUPERVISOR y 1 puesto más · OFICINA». No hay vista por puesto ni enlace con los cargos de la nómina.
- **Debería:** Tercera vista «Por puesto» en el conmutador existente (Por actividad / Lista de riesgos / Por puesto), con el puesto como encabezado y sus tareas y riesgos debajo, y un catálogo de puestos alimentado por los cargos de las personas de la faena. Si un cargo de la nómina no aparece en la MIPER, mostrarlo como «Sin evaluar» (misma lista que RIE-01a). Permitir más de un puesto por riesgo con etiquetas, no con texto concatenado.
- **Cruce:** —

### RIE-03 · Mayor · Los riesgos Importantes no exigen vínculo al programa y el KPI «críticos sin control» solo cuenta Intolerables
- **Pantalla:** `/prevencion/miper` portada y `/prevencion/miper/[id]` Inicio · captura(s): `desktop-prevencion-miper.png`, `desktop-prevencion-miper-detalle-cabrero-re04-tab-inicio.png`
- **Requisito:** Cada riesgo Importante o Intolerable debe tener medida, responsable y plazo en el programa, y se considera potencial fatal sin control si falta. — **Fuente:** Arts. 7-8 DS 44 [LEY]; sección 2.5 y sección 8.
- **Hoy:** `riskChecks` y `checkMiperCompleteness` piden el vínculo al programa solo si es Intolerable (`risk-checks.ts:15-17`, `completeness.ts:57-60`). En Cabrero, la tarjeta dice «46 · Exigen seguimiento · 0 con actividad en el plan» y aun así se puede aprobar. El KPI de la portada, «Riesgos críticos sin control 0 · Intolerables vigentes…», usa `isCriticalRisk` = Intolerable (`critical-control.ts:17-23`); un P2×C4 «Importante» (potencial de amputación o muerte según la escala) no entra. `resumen-panel.tsx` declara el dato «informativo; no cambia ninguna regla de envío».
- **Debería:** Exigir el vínculo a una actividad del programa también para Importante no controlado, y ampliar el KPI a «Importantes e Intolerables sin medida implementada o sin actividad en el programa», separando los dos niveles en el subtítulo. Mostrar en la fila del riesgo la insignia «Sin actividad en el programa» (ya existe `program-badges.ts`).
- **Cruce:** —

### RIE-04 · Mayor · No se registra el riesgo residual ni se vigila la jerarquía de controles
- **Pantalla:** `/prevencion/miper/[id]` Inicio y editor de riesgo · captura(s): `desktop-prevencion-miper-detalle-mininco-re04-tab-inicio.png` («Aún no se registra el efecto de las medidas»)
- **Requisito:** Medidas según jerarquía (eliminar → ingeniería → administrativas → EPP solo para el riesgo residual); evaluar el riesgo residual. — **Fuente:** Arts. 9 y 12 DS 44; FUF 13 [LEY]; Guía ISP [GUÍA]. La falta de EPP ante riesgo residual es la siguiente materia en monto sancionado (sección 6.3).
- **Hoy:** El mapa de calor tiene la mitad «Riesgo residual» vacía; en el editor RE-04 no hay paso para evaluarlo (los 4 pasos son Identificación, Evaluación, Medidas, Seguimiento; el único que escribe `residual_level` es el flujo legacy `prevention-risk-legal.ts:257`). El tipo de control sí existe (I-V), con «IV administrativo» como valor por defecto en medidas nuevas (`control-fields.tsx:28`) y como sugerencia por defecto del importador (`re04-measures.ts:276`).
- **Debería:** (1) En el paso «Evaluación» agregar P y C residuales y la clasificación resultante, obligatorios para Importante e Intolerable; (2) tarjeta del Inicio «Importantes/Intolerables cuya única medida es EPP o administrativa» con lista; (3) el tipo de control sin valor por defecto en medidas nuevas (obligar a elegir) y confirmación explícita de los tipos sugeridos por el importador antes de vigente.
- **Cruce:** —

### RIE-05 · Mayor · La metodología no cita la guía ISP vigente ni el código ISP del riesgo
- **Pantalla:** `/prevencion/miper/[id]` Evaluación del riesgo, Historial · captura(s): `desktop-prevencion-miper-detalle-mininco-re04-tab-historial.png`
- **Requisito:** Evaluar con la Guía ISP aprobada por Res. Ex. E668/2025 (VEP = P×C, 1-2-4; campos con código ISP del Anexo 3; separación de riesgos de seguridad, higiénicos y emergencias). — **Fuente:** Art. 7 inc. 4-5 [LEY]; Guía ISP [GUÍA].
- **Hoy:** El cálculo es correcto (`methodology.ts:34-64`). La fuente declarada es «Formato RE-04 CHOME … hoja de Criterios de Evaluación IPER de la matriz de Biodiversa» (`methodology.ts:1-6`, `RE04_METHODOLOGY.authoritySource`). Ninguna pantalla cita la Res. Ex. E668/2025 (tampoco hay referencias obsoletas a la Res. Ex. 149/2020). El factor es un catálogo propio de 11 ítems, sin código ISP; los riesgos higiénicos no se vinculan con límites del DS 594 desde la MIPER.
- **Debería:** Texto de metodología en «Ficha del documento» y en el Excel con «Guía ISP, Res. Ex. E668/2025»; columna opcional «Código ISP (Anexo 3)» y «Tipo (seguridad / higiénico / emergencia)» por riesgo; para higiénicos, enlace al GES de Higiene con su límite. Verificar con el prevencionista si el formato RE-04 del mandante prevalece.
- **Cruce:** —

### RIE-06 · Mayor · Enfoque de género y personas especialmente sensibles: casi sin soporte
- **Pantalla:** `/prevencion/miper/[id]` editor de riesgo y ficha · captura(s): no hay captura del editor; evidencia en `identification-step.tsx:73-77`, `antecedentes-form.tsx`
- **Requisito:** Considerar las características de las personas expuestas, con enfoque de género, identidad sexogenérica y personas sensibles (embarazo, lactancia, discapacidad, menores, adultos mayores); manejo manual de carga 25/20 kg y prohibición para embarazadas. — **Fuente:** Art. 7 inc. 2-3 y art. 11 DS 44; arts. 211-H, 211-I y 211-J CT [LEY]; Guía ISP Anexo 6 [GUÍA].
- **Hoy:** Tres contadores «Expuestas (F) / Expuestos (M) / Expuestos (otro)» por riesgo y los mismos tres en la ficha (la suma debe cuadrar con el total, bien). Ningún campo de persona sensible, ni análisis de género del riesgo, ni alerta de carga manual.
- **Debería:** Casilla por riesgo «Afecta de forma distinta a personas sensibles» con selector (embarazo/lactancia, discapacidad, menores de 18, adultos mayores, otra) y texto de la medida diferenciada; para riesgos «Ergonómico» con manejo manual de carga, mostrar los topes legales en el helper del campo. Mostrar en el Inicio «Riesgos con exposición de mujeres» (>0) y «Riesgos marcados con enfoque de género». Usar `Field` y `ChoiceCardGroup` como en el resto del editor.
- **Cruce:** —

### RIE-07 · Mayor · Catálogo de factores genérico: sin violencia externa, calor, UV ni plantilla de riesgos de Chome
- **Pantalla:** `/prevencion/miper/factores` · captura(s): `desktop-prevencion-miper-factores.png`
- **Requisito:** Riesgos de la sección 5: psicosociales (CEAL-SM), violencia y acoso incluida la externa, calor (art. 98 bis DS 594) y UV, trayecto, fatiga y turnos, alcohol y drogas. — **Fuente:** Art. 7 DS 44; DS 594; Res. Ex. 1.448/2022 MINSAL [LEY]; sección 5 [BP].
- **Hoy:** En las 37 tareas visibles de Mininco no se lee ninguna tarea de calor/UV ni psicosocial/violencia (el factor de cada riesgo no se ve en la lista). 11 factores: Locativo, Mecánico, Físico, Químico, Biológico, Eléctrico, Ergonómico, Psicosocial, Factor humano, Ambiente de trabajo, Tránsito. Calor, ruido, UV y vibración caen todos bajo «Físico»; violencia y acoso bajo «Psicosocial» sin distinguir la externa. La columna «En uso» muestra 0 para todos porque la captura es del catálogo, no de las MIPER importadas. No hay plantilla de riesgos por puesto.
- **Debería:** Biblioteca de plantillas «Puestos de Chome» (conductor ampliroll/tolva, grúa/rigger, horquilla, alzahombre, taller/soldadura, sustancias peligrosas, lodos, planta de mandante) con peligros mínimos de la sección 5 para copiar a la MIPER y editar. En el catálogo, subniveles o etiquetas dentro de Físico (calor, UV, ruido) y Psicosocial (violencia externa). Rotular la tabla de factores como [BP] cuando no deriva de la guía.
- **Cruce:** —

### RIE-08 · Menor · La difusión de la MIPER existe como documento aparte con acuses, sin vínculo con la versión sellada
- **Pantalla:** `/prevencion/miper/[id]` Historial y ficha; Documentación · captura(s): `desktop-prevencion-miper-detalle-mininco-re04-tab-historial.png`
- **Requisito:** MIPER disponible en el lugar de trabajo e informada a trabajadores, CPHS, Delegado y dirigentes sindicales; conocida por la línea de mando, con registro. — **Fuente:** Art. 7; art. 72 (registro fidedigno); FUF 4 y 60 [LEY].
- **Hoy:** Sí hay mecanismo: el tipo documental «MIPER-DIF – Difusión de la matriz de riesgos MIPER» exige acuse y acredita la actividad N°36 del programa por cobertura (`prevention-documents/taxonomy.ts:230-243`). Pero vive en Documentación: el Historial de la MIPER (versiones aprobadas, Excel, bitácora) no lo menciona, no enlaza la difusión con la versión sellada ni avisa si la versión vigente no tiene difusión. Sin salida PDF imprimible para exhibir en faena. (Rebajado de Mayor: la capacidad existe; falta la conexión. Cobertura real de destinatarios CPHS/Delegado/sindicato: No verificado, es del grupo GOB.)
- **Debería:** Bloque «Difusión de esta versión» en Historial que lea los acuses MIPER-DIF de la versión vigente (cobertura N de M, enlace al documento) con botón «Registrar difusión» que abra el alta del documento ya prellenado; aviso en el Inicio mientras no haya difusión. PDF imprimible por puesto como complemento del Excel.
- **Cruce:** —

### RIE-09 · Menor · Vigencia, revisión anual y reloj de 30 días existen en el backend y no se ven
- **Pantalla:** `/prevencion/miper/[id]` Revisión e Inicio · captura(s): `desktop-prevencion-miper-detalle-mininco-re04-tab-revision.png`
- **Requisito:** Revisión al menos anual y ante cambios; programa dentro de 30 días de la MIPER. — **Fuente:** Arts. 7 y 8 DS 44 [LEY].
- **Hoy:** La pestaña Revisión dice «Versión vigente: v1, aprobada el 09-12-2026 12:37». El código calcula `reviewDueAt` y abre una obligación de 30 días (`workflow.ts:274-308`), pero ni la portada ni el Inicio muestran «próxima revisión» ni «actualizar el programa antes del …». No hay disparadores visibles de revisión por accidente o riesgo grave (existe `createRiskReviewTrigger`, sin acceso desde la MIPER).
- **Debería:** En el encabezado del documento: «Vigente hasta 09-12-2027 · programa por actualizar antes del 08-01-2027 (quedan N días)» con estado vencido en rojo, y en la portada una columna «Próxima revisión». Mostrar los disparadores abiertos (accidente, cambio de proceso) como aviso en Inicio con botón «Iniciar nueva versión».
- **Cruce:** —

### RIE-10 · Mayor · El mapa de riesgos es una imagen con puntos de color: sin leyenda, símbolos, fecha ni cobertura
- **Pantalla:** `/prevencion/cgrd/mapa` · captura(s): `desktop-prevencion-cgrd-mapa-mininco.png`, `mobile-prevencion-cgrd-mapa-mininco.png`
- **Requisito:** Mapa con símbolos según la MIPER, actualizado cuando cambia la matriz, visible en cada lugar de trabajo, elaborado con asistencia técnica y participación del CPHS o Delegado, con la metodología de la Res. Ex. 129/2025. — **Fuente:** Arts. 62-63 DS 44 [LEY]; Res. Ex. 129/2025 [GUÍA]; FUF 53.
- **Hoy:** El título dice «(8 marcadores)» para una MIPER de 210 riesgos. El marcador es un círculo de 16 px cuyo color sale del nivel (`risk-map-panel.tsx:164-172`), sin forma ni símbolo por tipo de peligro. Con la captura completa: bajo el plano solo hay la ayuda «Clic sobre el plano…»; el plano trae una brújula y el rótulo «Plano de planta referencial». No hay leyenda de colores o símbolos, fecha de elaboración, versión de la MIPER usada, firma, registro de participación del CPHS ni botón de imprimir. Los marcadores se distinguen solo por color (verde y ámbar, difíciles de separar con daltonismo). El plano de ejemplo muestra «Patio de maniobras de grúa» y 8 puntos, sin forma que diferencie izaje, combustible o tránsito. Solo se admiten imágenes JPEG/PNG.
- **Debería:** (1) Leyenda fija bajo el plano con los símbolos por tipo de peligro (los de la Res. Ex. 129/2025, a verificar con la resolución) y los colores por nivel con su etiqueta; (2) pie del mapa con faena, «Basado en MIPER v1 vigente desde …», fecha de elaboración y de última actualización, elaboró / participó CPHS (selección del acta); (3) «Cobertura: N de M riesgos Importantes e Intolerables ubicados» con alerta si falta alguno; (4) botón «Imprimir / PDF a tamaño de exhibición»; (5) forma además de color en los marcadores.
- **Cruce:** —

### RIE-11 · Menor · Mapa: sin aviso si no hay MIPER vigente ni si el mapa quedó atrás de la matriz
- **Pantalla:** `/prevencion/cgrd/mapa` · captura(s): `desktop-prevencion-cgrd-mapa.png` (Cabrero sin plano), modal `cargar-plano`
- **Requisito:** El mapa se actualiza cada vez que cambia la matriz. — **Fuente:** Art. 62 DS 44 [LEY]; Res. Ex. 129/2025 [GUÍA].
- **Hoy:** El estado vacío ofrece «Cargar plano» aunque la faena no tenga MIPER publicada; recién al hacer clic en el plano se informa «Esta faena no tiene una matriz MIPER publicada» (`risk-map-panel.tsx:275`; fricción FR-18 verificada). El selector de peligros lista los 210 por nombre de peligro, sin búsqueda ni filtro por tarea o puesto. Al publicarse una versión nueva no hay marca de «mapa anterior a la versión». El parámetro de faena es `?mapWorksite=`, distinto del `?faena=` del resto.
- **Debería:** Mensaje previo «La faena aún no tiene MIPER vigente: primero publícala» con enlace; en el selector, `Combobox` con búsqueda (el patrón ya existe en el editor) y agrupado por actividad; insignia «Mapa anterior a la MIPER v2» y botón «Revisar marcadores» al sellarse una versión.
- **Cruce:** —

### RIE-12 · Mayor · El plan de emergencia se aprueba con 1 escenario y 1 rol, sin los escenarios mínimos de Chome ni cruce con la MIPER
- **Pantalla:** `/prevencion/emergencias/[planId]` · captura(s): `desktop-prevencion-emergencias-plan-detalle.png`, `…-plan-cabrero.png`, `…-modal-auto-agregar-escenario.png`, `mobile-prevencion-emergencias-plan-detalle.png`
- **Requisito:** Cubrir emergencias internas y externas conocidas y previsibles (mínimo de Chome: incendio, sismo, incendio forestal, derrame, accidente vehicular en ruta, emergencia en faena del mandante, calor extremo); VEP por escenario; coordinación con el mandante; coherencia con la MIPER. — **Fuente:** Art. 19 y art. 20 DS 44; FUF 27 y 29; art. 98 bis c) DS 594 [LEY]; guías D. Ex. 2/2023 MINTRAB [GUÍA].
- **Hoy:** `assessPlanReadiness` solo exige un escenario y un rol (`emergency.ts:130-145`); el propio código dice que el mínimo «lo define Prevención». El catálogo de tipos (`EMERGENCY_SCENARIO_TYPES`) no trae «calor extremo» ni «emergencia en faena del mandante»; «accidente en ruta» se aproxima con «volcamiento». Los obligatorios son los 5 del DO-41 (sismo, incendio estructural, corte de agua, corte de energía, asalto o robo), que no incluyen derrame ni incendio forestal. No hay VEP por escenario ni enlace al riesgo de la MIPER. El detalle muestra 5 escenarios por plan en las dos faenas.
- **Debería:** (1) Agregar al catálogo «Calor extremo (art. 98 bis)», «Accidente vehicular en ruta» y «Emergencia en faena del mandante»; (2) lista de comprobación en el plan «Escenarios mínimos de Chome» con estado y bloqueo blando al aprobar; (3) campos «Riesgo de la MIPER que origina el escenario» y «VEP (P×C)» por escenario; (4) en contactos, rol «Mandante — coordinador de emergencias» y fecha del último intercambio de planes; (5) en el inventario, potencial de extinción y altura de montaje del extintor. Confirmar con el prevencionista cuáles aplican por faena.
- **Cruce:** —

### RIE-13 · Menor · Plan aprobado sin aprobador, fecha, versión visible ni difusión
- **Pantalla:** `/prevencion/emergencias/[planId]` · captura(s): `desktop-prevencion-emergencias-plan-detalle.png`
- **Requisito:** Registro de elaboración/aprobación con nombre, fecha y firma; informar el plan según el art. 15; revisión periódica. — **Fuente:** Sección 7.0; art. 15 y art. 19 DS 44 [LEY]/[BP].
- **Hoy:** El encabezado muestra Estado, Faena, Código y «Acreditación PDTP N° 84 (histórico)». El servicio guarda `approvedByUserId` y `approvedAt` (`prevention-emergency.ts:426-427`) pero la pantalla no los muestra. No hay fecha de próxima revisión ni registro de difusión a las personas.
- **Debería:** Mostrar «Aprobó X · fecha», «Versión», «Revisión antes de …» y un bloque «Difusión del plan» (misma tabla que RIE-08). Botón «Descargar plan (PDF/Excel)» para exhibir a fiscalizador o mandante.
- **Cruce:** —

### RIE-14 · Menor · El simulacro no registra participantes ni si simula una emergencia real
- **Pantalla:** `/prevencion/emergencias` pestaña Simulacros y diálogo «Completar simulacro» · captura(s): `desktop-prevencion-emergencias-tab-simulacros.png`
- **Requisito:** Simulacro al menos 1 vez al año, simulando una emergencia real, con informe y mejoras. — **Fuente:** Art. 19 DS 44; FUF 28 [LEY].
- **Hoy:** Hay fecha, evidencia obligatoria, duración, tiempo de evacuación, resultado y derivación a CAPA (`plan-detail.tsx:836-910`): bien resuelto. Faltan n.° y nómina de participantes, el escenario y su origen, y el informe estructurado. La tabla del Simulacro muestra el código interno del escenario (`incendio_forestal`, `asalto_robo`) en vez de la etiqueta (`emergency-list.tsx:279, 296`). El indicador de cumplimiento mide por casilla del programa, no «al menos uno por año por faena».
- **Debería:** Campos «Personas participantes (n.°)» y «Participó el CPHS (sí/no)», y mostrar la etiqueta legible del escenario. En el panel, una fila por faena «Último simulacro: fecha · vence: fecha + 12 meses».
- **Cruce:** —

### RIE-15 · Mayor · Sin flujo de riesgo grave e inminente en este grupo
- **Pantalla:** `/prevencion/emergencias` · captura(s): no aplica (ausencia)
- **Requisito:** Informar, suspender, evacuar y respetar el derecho a interrumpir labores; revisar el plan y el programa e informar a trabajadores y CPHS. — **Fuente:** Art. 184 bis CT; arts. 18-19 DS 44; FUF 26 [LEY].
- **Hoy:** Búsqueda en `app/` y `lib/`: «riesgo grave e inminente» solo aparece como casilla manual de la certificación CPHS (`certification-panel.tsx:99`). Sin pantalla de registro ni gatillo de revisión de MIPER y plan.
- **Debería:** Acción «Declarar riesgo grave e inminente» desde la MIPER y el plan (faena, peligro, quién interrumpió, hora, comunicación a CPHS y mandante), que cree el disparador de revisión de la MIPER y del plan y una CAPA. Verificar con el grupo INC/CTL si vive en Incidentes o Permisos.
- **Cruce:** —

### RIE-16 · Mayor · Calor (art. 98 bis DS 594): ni plan, ni alerta diaria, ni escenario, ni evaluación
- **Pantalla:** `/prevencion/higiene`, `/prevencion/emergencias`, `/prevencion/miper` · captura(s): `desktop-prevencion-higiene-tab-programa-y-protocolos.png`
- **Requisito:** Informarse a diario de alertas DMC/SENAPRED; evaluar la exposición por puesto; plan de gestión, reducción y respuesta con participación de las personas trabajadoras; norma técnica MINSAL; TGBH. — **Fuente:** Art. 98 bis DS 594 (vigente desde 16-01-2026), arts. 96-98 [LEY].
- **Hoy:** El protocolo «Frío / calor» está en el catálogo con base legal «DS 594 arts. 96-99 · norma técnica MINSAL» (`minsal-protocols.ts:72-79`), sin el 98 bis. Sin agente «Calor (TGBH)» por defecto, sin registro de la alerta diaria, sin escenario «calor extremo» y sin factor propio en MIPER. Solo hay una capacitación sobre altas temperaturas y radiación solar (`training-occurrences-catalog.ts:183`).
- **Debería:** Agente de exposición «Calor (TGBH)» con límite según tabla del DS 594; bloque «Plan de calor» por faena con las cuatro obligaciones del 98 bis (a-d) y su evidencia; registro diario ligero de la alerta consultada (solo en temporada); enlace al escenario «Calor extremo» (RIE-12) y a riesgos de MIPER. Actualizar la base legal del protocolo.
- **Cruce:** —

### RIE-17 · Mayor · Sustancias peligrosas y lodos sanitarios: sin soporte en la plataforma
- **Pantalla:** sin pantalla (grupo RIE) · captura(s): no aplica
- **Requisito:** HDS en formato SGA disponible en el puesto y trasladada a la información de riesgos; almacenamiento (DS 43), residuos del taller (DS 148), transporte de sustancias peligrosas (guía con clase y n.° ONU, HDS, vehículo ≤ 15 años, tacógrafo); lodos: clase, autorización sanitaria, vehículo estanco. — **Fuente:** Art. 15 N°4 DS 44; DS 57/2019; DS 43/2015; DS 148/2003; DS 298/1994; DS 4/2009 arts. 15-16 [LEY].
- **Hoy:** Búsqueda de HDS, ONU, SGA, DS 298, DS 43, DS 148 y «lodo» en `app/` y `lib/`: sin resultado relacionado (solo un ítem de observación de escalones con «lodos»). Chome transporta ambas cargas y la MIPER las contempla (sección 5).
- **Debería:** Módulo mínimo «Sustancias y cargas»: catálogo de productos con HDS adjunta (fecha), clase/ONU, ubicación de almacenamiento; por viaje o cliente, constancia de entrega de HDS; para lodos, clase, autorización sanitaria y vigencia del generador. Vincular el producto al riesgo de la MIPER y a la información de riesgos. Si existe en otro módulo (bodega, flota), enlazarlo desde Higiene; esto no se pudo comprobar con las capturas.
- **Cruce:** —

### RIE-18 · Mayor · Nivel de acción 50 % del límite por defecto, también para ruido en dB(A)
- **Pantalla:** `/prevencion/higiene/grupos/[groupId]` y diálogo «Nuevo agente» · captura(s): `desktop-prevencion-higiene-grupo-detalle.png`
- **Requisito:** El ruido se evalúa con 85 dB(A) lento para 8 h y según PREXOR; los riesgos higiénicos se evalúan con los límites del Título IV DS 594. — **Fuente:** Arts. 74-75 DS 594; PREXOR [LEY]; el nivel de acción de PREXOR: No verificado.
- **Hoy:** `actionLevelFactor` vale 0,5 por defecto (`prevention-hygiene.ts:105`) y la ficha del grupo muestra «Límite permisible 85,0000 dB(A) · Nivel de acción 42,5000 dB(A)». La medición de 81 dB(A) aparece con «Límite / nivel de acción vigente 85,0000 / 80,0000», que no coincide con la ficha. Una escala logarítmica en decibeles no se reduce a un porcentaje del límite. Con ese valor toda medición sobre 42,5 dB(A) dispara «Sobre el nivel de acción» y vigilancia.
- **Debería:** Nivel de acción editable en la unidad del agente (no factor) y precargado por protocolo (PREXOR) con la fuente citada; que la ficha y la fila de medición usen el mismo valor; mostrar siempre «dB(A) lento, jornada de 8 h». Confirmar con la mutualidad el nivel de acción de PREXOR.
- **Cruce:** —

### RIE-19 · Mayor · Vigilancia de la salud: sin solicitud al organismo administrador, tiempo trabajado ni traslado de puesto
- **Pantalla:** `/prevencion/higiene` pestañas Vigilancia y Programa y protocolos; programa-detalle · captura(s): `desktop-prevencion-higiene-programa-detalle.png`, `desktop-prevencion-higiene-tab-programa-y-protocolos.png`
- **Requisito:** Solicitar al OAL la incorporación de puestos expuestos a los programas; autorizar la asistencia a exámenes como tiempo trabajado; traslado sin merma de remuneración por EP; cumplir prescripciones del OAL. — **Fuente:** Arts. 67-70 DS 44; FUF 54-58 [LEY].
- **Hoy:** Matrícula del GES al programa, ciclos con «Citado/Asistió/Ausente/Exento», resultado con «ID del registro de salud» (el dato clínico queda cifrado en otro dominio, buena práctica de privacidad). El programa lleva «Fundamento: DS 594 y protocolo PREXOR». No existe la solicitud formal al OAL ni su respuesta, ni la marca «asistencia en horario de trabajo», ni el traslado por EP (art. 69). El protocolo «Evaluación cuantitativa por mutual» presume un OAL (no confirmado). Siete de los ocho protocolos aparecen «Por evaluar» y «8 sin pronunciamiento».
- **Debería:** En el programa de vigilancia, bloque «Solicitud al organismo administrador» (fecha, folio, respuesta, prescripciones recibidas) y casilla «Asistencia en horario de trabajo»; acción «Registrar traslado de puesto por EP» (art. 69) enlazada a la ficha de la persona; campo «Organismo administrador» por faena (a confirmar) y usarlo en lugar de «mutual».
- **Cruce:** —

### RIE-20 · Menor · Referencias normativas de los protocolos fuera del respaldo de la skill (No verificado)
- **Pantalla:** `/prevencion/higiene` Programa y protocolos · captura(s): `desktop-prevencion-higiene-tab-programa-y-protocolos.png`
- **Requisito:** Todo requisito con fuente exacta y vigente. — **Fuente:** Regla 2 de la skill.
- **Hoy:** La columna «Base legal» cita «Res. Ex. 1433/2022 MINSAL · DS 594 art. 70» (PREXOR), «PLANESI · DS 594 art. 66», «Ley 20.096 · DS 594 art. 109 bis» (UV), «Res. Ex. 804/2012 · DS 594 art. 110 a.1» (TMERT), «DS 3/1985 MINSAL» y la periodicidad por defecto de 24 meses para psicosocial (`minsal-protocols.ts`). La skill solo respalda la Res. Ex. 1.448/2022 y dice «Verificar» la periodicidad y el umbral del CEAL-SM. Ningún DS 40/DS 54/ODI aparece en este grupo (los comentarios internos en `cphs.ts` hablan del DS 54 derogado pero no se muestran).
- **Debería:** Marcar en pantalla «Fuente no verificada» o enlazar a LeyChile cada cita antes de mostrarla; no preseleccionar 24 meses para psicosocial sin confirmar con el OAL.
- **Cruce:** —

### RIE-21 · Menor · Moderado con consecuencia Alta no tiene seguimiento
- **Pantalla:** `/prevencion/miper/[id]` Inicio · captura(s): `desktop-prevencion-miper-detalle-cabrero-re04-tab-inicio.png` (celda P1×C4 = 8 riesgos «Moderado»)
- **Requisito:** Según la guía, un Moderado con consecuencia extremadamente dañina requiere acción posterior para precisar la probabilidad. — **Fuente:** Guía ISP / criterio RE-04 (`CLASSIFICATION_CRITERIA.moderate`, `methodology.ts:44`) [GUÍA].
- **Hoy:** La app copia el texto del criterio pero no lo aplica: los P1×C4 cuentan como «no graves» y no generan advertencia.
- **Debería:** Insignia «Moderado · consecuencia alta» en la fila y filtro en la matriz, con el texto del criterio como ayuda.
- **Cruce:** —

### RIE-22 · Menor · CGRD: cita «DS 44» sin artículo y códigos de PDTP como jerga
- **Pantalla:** `/prevencion/cgrd` · captura(s): `desktop-prevencion-cgrd.png`, `mobile-prevencion-cgrd.png`
- **Requisito:** Referencia vigente con artículo. — **Fuente:** Regla 3 de la skill.
- **Hoy:** Subtítulo «Comité, matriz GRD y actas del CGRD (DS 44) — distinto del Comité Paritario». La skill no describe un «CGRD» ni cifra su exigibilidad («el comité es exigible desde 26», tamaño de dotación); el plan de emergencia del art. 19 sí. Los diálogos se refieren a «la N°80» y «la N°81 del PDTP» sin explicar.
- **Debería:** Reemplazar «(DS 44)» por el artículo preciso o «instrumento interno de Chome» si no es exigencia legal; explicar «N°80/N°81» como «actividad del programa». Verificar la fuente de la exigencia con el prevencionista.
- **Cruce:** —

### RIE-23 · Menor · Teléfonos de la mutualidad escritos en los procedimientos con organismo no confirmado
- **Pantalla:** `/prevencion/emergencias/[planId]` · captura(s): `desktop-prevencion-emergencias-plan-detalle.png`
- **Requisito:** Organismo administrador no confirmado → Verificar. — **Fuente:** Contexto del encargo.
- **Hoy:** Todos los procedimientos incluyen «Mutual de Seguridad 1407» (`emergency-threats.ts:45`).
- **Debería:** Tomar el organismo y su teléfono de un dato de la faena y mostrar «Verificar» hasta que Prevención lo confirme.
- **Cruce:** —

### RIE-24 · Observación · La evidencia de verificación de una medida crítica es solo una referencia de texto
- **Pantalla:** `/prevencion/miper/controles/[id]` · captura(s): `desktop-prevencion-miper-control.png`
- **Requisito:** Registro documental fidedigno y a disposición del fiscalizador. — **Fuente:** Art. 72 DS 44; FUF 60 [LEY] (acreditación).
- **Hoy:** Se registra «Referencia de evidencia» (campo de texto obligatorio, `verify-control-form.tsx:70-71`); el aviso dice que no se adjunta archivo. El control del ejemplo es «Control crítico» (LOTO) con riesgo «Medio».
- **Debería:** Opción de adjuntar archivo con `EvidenceField` (ya usado en CGRD). Uniformar «Riesgo Medio» (vocabulario de 4 niveles del mapa) con «Moderado» de la MIPER.
- **Cruce:** —

### RIE-25 · Observación · Antes de enviar a revisión faltan datos de la ficha que el importador no trae
- **Pantalla:** `/prevencion/miper/[id]` ficha del documento · captura(s): `desktop-prevencion-miper-detalle-cabrero-re04-tab-revision.png`
- **Hoy:** El envío se bloquea si falta el representante de la empresa en la faena y el error se conoce al enviar (`completeness.ts:38`; FR-01 verificada); también se exige dotación F/M/otro.
- **Debería:** Lista previa «Antes de enviar: faltan 3 datos» en la barra de flujo con enlaces a cada campo.
- **Cruce:** —

## Usabilidad y móvil (sin efecto normativo directo)
- RIE-26 · Menor · Simulacros (`/prevencion/emergencias`) · la columna «Escenario» muestra códigos internos (`incendio_estructural`, `asalto_robo`) → mostrar `emergencyScenarioTypeLabel` y la etiqueta del plan.
- RIE-27 · Menor · Navegación · el menú lateral dice «Matriz IPER», el título «Matriz de riesgos», el subtítulo «MIPER · RE-04» y la skill «MIPER»: tres nombres para lo mismo → usar «MIPER» o «Matriz de identificación de peligros y evaluación de riesgos» en menú, título y migas.
- RIE-28 · Menor · Higiene (`/prevencion/higiene`) · «Evaluación cuantitativa N°45 · 2026», «GES», «PREXOR», «PLANESI», «Programas con vencidos» sin glosario → texto de ayuda de una línea («GES = grupo de exposición similar») y enlace a la norma.
- RIE-29 · Menor · Móvil 390 px · las tablas de Higiene (`mobile-prevencion-higiene.png`) y el calendario CGRD (`mobile-prevencion-cgrd.png`) cortan columnas (Faena, Expuestos; abril en adelante) con scroll horizontal sin pista; las pestañas de Higiene se cortan («Pa…»). La MIPER y el plan de emergencia en lista de tarjetas sí se leen bien. → tarjetas apiladas (`ResponsiveDataList`, ya usado en Emergencias) en Higiene y mes seleccionable en el calendario.
- RIE-30 · Observación · Plan de emergencia móvil · la tabla de escenarios queda cortada en la columna «Procedimiento» (`mobile-prevencion-emergencias-plan-detalle.png`); en terreno el procedimiento es lo más necesario → mostrar el procedimiento como tarjeta desplegable por escenario.
- RIE-31 · Observación · Estados vacíos poco útiles · «Todavía no hay actividades exigibles en el programa» en CGRD y Emergencias no dice por qué (plan en borrador, programa sin activar; FR-20 verificada en `slot-compliance-calendar.ts:119`) → decir la causa y el paso.
- RIE-32 · Observación · Mapa · el título «Plano de planta — Faena Mininco (2026) (8 marcadores)» confunde año del plano con período de la MIPER; el texto de ayuda dice «Clic sobre el plano…» pero en móvil no hay gesto alternativo para ubicar con precisión.
- RIE-33 · Observación · Cabrero (CGRD) · la matriz GRD mostrada es «Faena Sur v1» dentro de la faena Cabrero: probable efecto de la siembra, no concluir.

## Lo que está bien resuelto (breve)
- MIPER: escalas 1-2-4 y bandas de la Guía ISP correctas; clasificación calculada, no tecleada; tipo de control I-V con jerarquía; responsable y plazo obligatorios; medida existente se verifica con frecuencia, la nueva lleva plazo.
- Flujo de revisión con ronda, observaciones, segregación (quien elabora no revisa ni aprueba), versión sellada inmutable con hash y Excel por versión, historial de cambios, reloj de 30 días y disparador anual creados al sellar.
- Mapa de calor P×C con vista inherente y vínculo de cada cifra a la lista filtrada; barras por nivel en la portada con los cuatro niveles.
- Plan de emergencia: contenido congelado al aprobar, quien crea no aprueba, simulacro con evidencia obligatoria y derivación a CAPA, inventario de extintores con vencimientos.
- Higiene: «sin límite declarado» se informa «no comparable», nunca «cumple»; panel anonimizado que suprime grupos pequeños; el dato clínico no se guarda en esta pantalla.

## No verificado / dudas para el prevencionista
- No hay captura del editor de riesgo ni de la ficha del documento (lo dicho de ellos viene del código); los factores por riesgo de Mininco no se ven en la lista por tarea.
- ¿Mininco omite realmente izaje/grúa, alzahombre, horquilla, lodos, calor y UV, o están dentro de los 59 riesgos de «Transporte de residuos» o los 39 de «Mantención estructural»? Cabrero no se revisó tarea por tarea.
- ¿El formato RE-04 de Biodiversa/Arauco prevalece sobre el formato de la Res. Ex. E668/2025 en el formato exigido por cada mandante? Confirmar contra el Reglamento Especial de Arauco v03 [MANDANTE].
- Símbolos y requisitos del mapa según la Res. Ex. 129/2025: la skill no los detalla; verificar el texto oficial antes de implementarlos.
- Nivel de acción de PREXOR y periodicidad del CEAL-SM: no están en la skill; verificar con el organismo administrador.
- Fuente y exigibilidad del «CGRD» (comité exigible desde 26 personas, N°80/N°81): no consta en la skill.
- Organismo administrador y cotización adicional: no confirmados; la vigilancia y los teléfonos de emergencia dependen de ello.
- Existencia de módulos de HDS, sustancias, lodos o riesgo grave e inminente fuera de Prevención (bodega, flota, incidentes): se buscó en `app/` y `lib/` sin resultado, pero otro grupo puede tenerlos.
