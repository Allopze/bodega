# GPS y ralentí · Revisión del correo diario de flota

## 1. Contexto y diagnóstico

La jefatura debe poder ubicar un desvío, identificar horas de motor sin turno y distinguir los porcentajes que se calculan por turno y por día calendario. Las capturas de Cholguán sirvieron para identificar las preguntas que debe responder el informe. La vista previa usa datos ficticios de la prueba de integración del 14 de diciembre de 2026. El servicio y la plantilla son los que usa la tarea programada.

**Resultado de la revisión**. Se comprobó el HTML en navegador y se simuló el envío. Queda pendiente la recepción en clientes reales. El cambio conserva el asunto, los destinatarios, la programación y el control de reenvíos.

## 2. Revisión por dimensión

| Dimensión | Resultado | Criterio |
| --- | --- | --- |
| Uso en terreno | El primer mapa se ve en la primera pantalla de 390 × 844 px. Hay un enlace a Turnos con el día ya seleccionado. | Proximidad de la acción al dato que la motiva. |
| Jerarquía | Los avisos GPS preceden al detalle mensual. Los dos porcentajes de la faena comparten la meta y explican sus bases. | Comparación y agrupación por tarea. |
| Accesibilidad | Las barras incluyen valores escritos. Los enlaces tienen 48 px de alto en la muestra principal. | Uso del color, foco y tamaño de objetivo. |
| Adaptación a pantalla | Las tablas separan los valores en escritorio y los agrupan en pares de líneas en móvil. | Reflujo a 320 px sin desplazamiento horizontal. |

## 3. Hallazgos y decisiones

- La alerta de velocidad guardaba el estado de la automatización de OnWay. Ese estado no acredita una revisión humana. El mensaje conserva la medición, el límite, el exceso y el enlace al mapa cuando existe. La primera plantilla se conserva en `original.html`. El comparador contrasta la versión de 640 px con la nueva, ambas con la misma información operativa.
- La fila de prueba de KA-1 alcanza su mayor distancia a las 10:04 y finaliza a las 10:07. El mapa principal abre el punto de las 10:04. El texto «A 1,5 km al este de El Salto, Viña del Mar» indica una referencia cercana. Los 4,6 km se miden respecto del recorrido habitual. El aviso no determina que el conductor haya llegado a un destino ni que exista una infracción.
- Se consultan localmente 6.933 referencias pobladas de [GeoNames Chile](https://download.geonames.org/export/dump/CL.zip), bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). La transformación está en `scripts/build-chile-localities.mjs`. Conserva el nombre, la comuna de referencia si está disponible y las coordenadas. Para distancias menores a 200 m se indica el sector. Si no hay referencia a menos de 15 km se muestran coordenadas. Generar el correo no envía posiciones a un geocodificador.
- En Faena Norte, los turnos medidos suman 4,5 h de ralentí y 11 h de ralentí más trabajo, un 40,9 %. El día calendario de VisionLink suma 2,5 de 10 h, un 25 %. La alerta identifica 3 h sin turno entre las 14 y las 17. El turno nocturno cuenta en la fecha en que comenzó. El porcentaje horario excluye el tiempo de motor de tipo `running`, que sí cuenta en el motor encendido.
- Por equipo, se usan litros de VisionLink por día. Por turno, el correo estima litros en proporción a las horas de ralentí de cada parte del turno sobre todo el ralentí de su fecha, incluidas las horas sin turno. Las fechas abiertas o sin consumo conocido no aportan litros. El turno de noche de KA-1 muestra 0,6* L y explica que falta el dato del 15 de diciembre. La pantalla de Turnos no se modificó.
- Para cada turno y cada equipo-día, los litros sobre meta se estiman con las horas de ralentí que exceden las horas de trabajo multiplicadas por meta ÷ (1 − meta), a la tasa de consumo en ralentí. Se suman los excesos individuales. Los porcentajes acumulados se ponderan por horas. Las dos series de barras HTML muestran los valores diarios y una fila con los acumulados. Se diferencian los días sin uso de los días sin dato.
- Los traslados se resuelven con la estadía del equipo en cada fecha. Se excluyen el uso personal y los vehículos inactivos. La utilización diaria y los tramos horarios se consultan por separado. Si falta la sincronización diaria, se conservan las mediciones horarias válidas.
- El logo que usa la plataforma, `public/chome_logo_white.svg`, aparece junto a «Servicios Industriales Chome». El servicio genera un único PNG de 144 px por ejecución y lo adjunta al correo con el identificador `chome-flota`. La plantilla lo presenta a 46 px. El nombre sigue visible como texto aunque falte la imagen. La vista previa local incluye el PNG dentro del HTML para abrirlo sin conexión.
- Desde 800 px de ancho, los excesos de velocidad y las salidas de ruta se leen en paralelo. También se presentan lado a lado los dos gráficos mensuales. Desde 960 px el resumen operativo ocupa tres columnas. El contenido llega a 1.040 px. En móvil y sin los estilos de cabecera se conserva una columna.

### Comparación en escritorio

Mediciones en Chrome a 1.440 px de ancho con los mismos datos de integración. Las posiciones se cuentan desde el borde superior del documento.

| Medición | Antes | Ahora |
| --- | ---: | ---: |
| Ancho del contenido | 640 px | 1.040 px |
| Altura del correo | 4.702 px | 3.101 px |
| Inicio de excesos de velocidad | 491 px | 354 px |
| Inicio de salidas de ruta | 986 px | 354 px |
| Primer enlace al mapa | 607 px | 493 px |
| Inicio de ralentí | 1.396 px | 907 px |
| Inicio del resumen operativo | 3.763 px | 2.529 px |
| Altura con 50 eventos y turnos | 9.334 px | 7.706 px |
| HTML del correo de integración | 40.283 bytes | 48.262 bytes |
| HTML con 50 eventos y turnos | 75.932 bytes | 83.911 bytes |

La altura de la muestra principal se redujo un 34 % en escritorio. A 390 px de ancho pasó de 4.877 a 4.909 px y el primer mapa aparece a 622 px. El tamaño del HTML de envío excluye los 3.914 bytes del PNG adjunto.

## 4. Verificación

- Pasaron 235 pruebas rápidas y 47 de integración con PGlite. Incluyen el formato HTML y texto plano, el transporte de correo, la correspondencia entre la referencia del logo y el PNG, las rutas GPS, la automatización de OnWay, los turnos y la tarea programada. También pasaron la comprobación de tipos, el lint de los archivos revisados y `git diff --check`.
- Playwright comprobó siete variantes en Chrome y WebKit con 14 anchos entre 320 y 1.920 px, incluidos 799 y 800 px. Se probaron el informe de integración, cinco eventos, 50 eventos, textos largos, ausencia de datos, eliminación de estilos de cabecera y 50 eventos con turnos. En las 196 combinaciones no hubo desbordamiento horizontal y los enlaces midieron al menos 44 px de alto. No se observaron errores de consola ni solicitudes externas durante la carga.
- Axe no detectó infracciones en 15 comprobaciones a 320, 900 y 1.440 px. Se comprobó la navegación por teclado y el ancho con zoom CSS al 200 %. En ambos navegadores se probaron las 12 combinaciones de ancho y versión del comparador y sus seis enlaces locales.
- En [el comparador](../evidence/correo-flota-2026-12-15/comparar.html) se puede alternar entre las versiones. También están disponibles [el correo completo](../evidence/correo-flota-2026-12-15/correo.html), [el texto plano](../evidence/correo-flota-2026-12-15/correo.txt), [la captura de escritorio](../evidence/correo-flota-2026-12-15/escritorio.png) y [la captura móvil](../evidence/correo-flota-2026-12-15/movil.png). Estas evidencias locales se excluyen de Git.
- El transporte se simuló. No hubo envío real ni uso de producción. Falta validar la recepción en Gmail, Outlook y Apple Mail, el modo oscuro y el lector de pantalla del cliente. El peso puede crecer con el número de faenas y turnos. La prueba de 50 alertas no establece un límite universal de tamaño.
