# Crear una actividad en cuatro preguntas

**Fecha:** 2026-12-21 y 22 · **Rama:** `feat/pdtp-vinculacion-bidireccional` · **Commits:** `4bb884d8b` a `8c6e2ac5b` · **Sin migraciones** ni cambios en el motor de cálculo o la huella firmada. La corrección de la planilla y los Excel es posterior y tiene su propia sección.

## Por qué

El formulario funcionaba, pero la jefa de prevención no podía usarlo sola. Un recorrido con su perfil (no es muy tecnológica; espera claridad y mínima fricción) dejó 10 hallazgos, F114 a F123. Los más graves le hacían guardar algo distinto de lo que creía.

## Qué cambió para ella

| Antes | Ahora |
|---|---|
| 27 controles en casi dos pantallas | Cuatro preguntas: qué hay que hacer, quién responde, para cuándo y cómo sabremos que se cumplió |
| Hasta tres «Más opciones» | Un solo «Ajustar detalles» |
| Responsable, calendario y submódulo ya elegidos en silencio | Parten vacíos y se piden junto a su campo |
| «90 % de los conductores» exigido completo cada mes desde enero | Una fecha límite, con aviso. Si elige que se repita, se le advierte |
| «Código de catálogo» obligatorio | Se genera desde el título |
| El título no se podía corregir desde el programa | Se corrige en «Editar», y los demás programas conservan el suyo |
| La lista no mostraba responsable, fecha ni meta | Cada fila lo dice en una frase |
| «Ninguna semana planificada» acusaba a actividades con fechas | Sólo nombra a las que de verdad no tienen |
| «Editar programa» escondido en «⋯» | «Agregar actividades» visible en la tarjeta y en la página del borrador |

## Defectos que se encontraron en el camino

La revisión independiente (Opus, sólo lectura) encontró 1 alto, 7 medios y 7 bajos. Se corrigieron todos.

- **Alto: guardar sin tocar nada volvía a exigir la meta los 12 meses.** Al editar, el servidor reponía la grilla de semanas antigua y el indicador sumaba esas semanas a la fecha límite. **El código es anterior a esta rama.** Ahora una actividad con fecha o frecuencia propia no escribe en la grilla y limpia lo que haya sobrado, y el formulario sólo envía lo que cambió. Tiene pruebas de ida y vuelta en PGlite y en E2E.
- **Una meta de personas sin calendario se prometía y no se medía.** Ya no se ofrece.
- **Corregir un título bloqueaba la importación de Excel de otros programas.** Las coincidencias se agrupan por actividad.
- **Otro borrador mostraba el título corregido como propio.** Cada programa muestra el que adoptó.

La E2E encontró dos más: «Editar» no recibía el permiso para corregir el texto, y al corregir un título la falta seguía escrita en la descripción que se había copiado de él.

## Recorrido como la jefa de prevención

Lo hizo un subagente que no participó en la construcción, con los permisos reales del rol `prevencionista`, a 1366×768 y 390×844. Veredicto sobre `321ddf757`: **«Sí, la crearía sola»**.

| Medida | Antes | Meta | Resultado |
|---|---|---|---|
| Controles visibles al abrir | 27 | ≤ 12 | 12 |
| Bloques plegados | hasta 3 | 1 | 1 |
| Clics desde Inicio | 8 | ≤ 6 | 6 |
| Actividad del 90 % sin código ni curso | rechazada | se guarda al primer intento | se guarda |
| Meta del 90 % exigida | cada mes desde enero | una vez | una vez, en la fecha límite |
| Aviso falso de semanas sin planificar | aparece | no aparece | no aparece |
| Responsable, fecha y meta en la lista | no | sí | sí |

El recorrido dejó observaciones nuevas, corregidas en `452ce921b` y `df17f2af3`:

- En «Actividades» la actividad aparecía con otro nombre y, si tenía fecha propia, decía «No programada este mes».
- Un error dentro de «Ajustar detalles» podía quedar fuera de la vista.
- Al elegir una conocida no se sabía cuáles ya estaban en el programa.
- La meta de personas partía con grupo y porcentaje ya elegidos.
- Al recuperar un formulario a medias no se avisaba.
- «Crear curso» desaparecía si la lista ya tenía cursos.
- Quedaban palabras del sistema, como «instrumento».

Repitió sólo lo afectado sobre `df17f2af3`. El veredicto siguió en «sí», con un caso que la trababa: si dejaba un dato inválido en «Ajustar detalles», lo plegaba y volvía a guardar, leía «Revisa los campos marcados.» sin ver ninguno. La apertura de ese bloque está animada, y en el primer cuadro el navegador ignora el foco. Se corrigió en `8c6e2ac5b`, junto con lo demás que apareció:

- «Recuperamos lo que habías dejado a medias» salía sobre un formulario en blanco.
- La explicación de la meta decía otra cosa antes de elegir el grupo.
- «Crear curso» proponía 2026 viniendo del programa 2027.
- «Actividades» no nombraba el hecho que dispara la actividad ni marcaba las retiradas.

Estos últimos arreglos los comprobó el coordinador en pantalla; el subagente no repitió el recorrido.

## La planilla y los Excel suman las fechas propias

Una actividad con fecha o frecuencia propia no tiene semanas en la grilla: su plan son las fechas que nacen al activar el programa. El indicador las contaba, pero la planilla «Actividades», el Excel de la hoja y el RE-36 las mostraban sin plan. Ahora usan las mismas reglas que el indicador:

- **Plan del año y plan exigible.** Una actividad mensual en un programa activado el 10 de abril muestra 12 en el año y 9 exigibles.
- **Lo que no cuenta.** Las fechas canceladas o que no aplican salen de las dos cifras. Una cumplida cuyo registro fue rechazado sigue en el plan y no suma como ejecutada.
- **Metas de personas.** La fecha aparece ejecutada sólo cuando se cumple la meta. El avance va aparte: «4 de 9 personas». El indicador pesa estas metas por el tamaño del grupo y la planilla cuenta fechas, como ya hacía con las de la grilla; por eso sus totales no coinciden en ese caso.
- **Borradores.** Muestran el plan completo antes de activarse.
- **Estado y fecha.** La fila dice las dos cosas, por ejemplo «Atrasado · 2 meses» y «Cada mes».
- **Vista semanal.** Estas actividades ahora aparecen en «Esta semana», con «Registrar» y el desvío «No realizada». «No aplica», «Reprogramada» y «Fijar meta por faena» no se ofrecen ahí, porque actúan sobre la grilla.
- **Cierres ya firmados.** No aparecen «con cambios»: las celdas nuevas del RE-36 quedan fuera de la huella.

| Revisión | Resultado |
|---|---|
| Planilla e indicador iguales, por actividad, faena y mes, sobre un programa de prueba con dos versiones y seis faenas | En verde |
| PGlite: 16 archivos de planilla, RE-36, cierres, cobertura y versiones | 390 pruebas en verde, 1 omitida |
| Unitarias: PDTP, exportación, `lib/prevention` | 183 archivos, 1.858 pruebas en verde; tras el último ajuste de pantalla se repitieron las 465 de PDTP |
| `npm run typecheck`, lint de los archivos tocados y compilación de producción | En verde |
| E2E de planilla, registro, desvíos, cierre, exportación, creación y vinculación | 57 en verde |
| Recorrido en Chromium a 1366 y 390 px, con los dos Excel abiertos | Cifras correctas, sin errores de consola ni desborde |
| Accesibilidad (axe, WCAG 2.2 AA) de la tabla, anual y semanal, a 1366 y 390 px | 0 violaciones |

- **Cifras de referencia.** Se regeneró el archivo que las guarda: cambiaron las 14 de la planilla y ninguna de las otras 57.
- **Consultas.** La planilla de todas las faenas pasó de 14 a 16, con cualquier número de faenas. Una la había agregado antes esta rama, por los títulos del catálogo, y la prueba que lo vigila habría fallado en el CI.

## El avance por eje, el reporte y los objetivos del cierre también las suman

Estas tres vistas seguían leyendo sólo la grilla: con 6 de 9 fechas cumplidas, el reporte de gestión decía 0 / 0. Ahora usan las mismas celdas que la planilla, y con eso también las suma la sugerencia de la evaluación anual, que se calcula con el reporte.

- **Avance por eje.** Suma las fechas propias de cada faena. Las metas de personas siguen fuera del eje, como todas las de cobertura.
- **Reporte de gestión y su Excel.** Respetan los meses del filtro. En una meta de personas, «Ejecutado» es la meta cumplida y debajo dice cuántas van: «4 de 9 personas». El Excel agrega la columna «Meta de personas» sólo cuando hay alguna.
- **Objetivos del cierre mensual.** Se miden por las celdas que dibuja el RE-36, hasta el mes del corte.

**Meses ya cerrados.** El reporte y los objetivos entran en la huella que decide si un cierre aparece «con cambios». Cada cierre guarda ahora la regla con que se midió (`schemaVersion`) y se recalcula con esa misma regla:

- Un mes firmado antes conserva sus cifras y no aparece «con cambios» por la fórmula nueva. Un cambio real en una de sus fechas sí se avisa.
- Los cierres nuevos usan la regla nueva. Un mes reabierto y vuelto a cerrar también.

| Revisión | Resultado |
|---|---|
| Reporte y eje iguales al indicador, por actividad y faena, sobre el programa de prueba con dos versiones y seis faenas | En verde; el eje se comparó entonces sólo en la versión vigente |
| 40 cierres generados con el código de `main` (`ad163c3d8`) y recalculados con esta rama | Los 40 conservan su huella; en 31 la regla nueva sí cambiaría las cifras |
| PGlite: 43 archivos que usan estas vistas, el indicador o los cierres | 980 pruebas en verde, 1 omitida (dos esperaban la regla anterior: se actualizaron y se repitieron sus archivos) |
| Unitarias relacionadas | 32 archivos, 402 pruebas en verde, 3 omitidas |
| `npm run typecheck`, `npm run lint` y compilación de producción | En verde |
| E2E: cierre del mes y del año, evaluación anual, flujo, atrasadas, desvíos, exportación, creación, obligaciones, revisión a mitad de año y, aparte, reporte de gestión | 41 en verde |
| Recorrido en Chromium con una mensual (6 de 9) y una meta de personas (4 de 9): reporte y tablero a 1366 y 390 px; el Excel, un cierre de mayo y la evaluación anual a 1366 px | Cifras correctas, sin errores de consola ni desborde; el cierre nuevo no aparece «con cambios» |
| Accesibilidad (axe, WCAG 2.2 AA) del reporte, a 1366 y 390 px | 0 violaciones |

- **Cifras de referencia.** Cambiaron las 4 del avance por eje y ninguna de las otras 67.
- **Consultas.** El avance por eje pasó de 14 a 15, con cualquier número de faenas.
- **Una prueba corregida.** «El reporte de gestión cuenta el hecho en el mes de su ocurrencia, igual que el indicador» fijaba un plan de 1 cuando el indicador decía 3. Ahora compara contra el indicador y conserva el caso anterior con la regla de los cierres ya firmados.

## Los cuatro puntos que quedaban abiertos

- **Pedir «No aplica» o cancelar una fecha (F131).** En las actividades con fechas propias, «Declarar desvío» ofrece ahora «No aplica» y «Cancelar la fecha», en la vista anual y en la semanal. Se elige la fecha por su día y se escribe el motivo. La solicitud queda «En revisión» en la fila, la revisa otra persona en Aprobaciones y quien la pidió puede retirarla. Mientras tanto la fecha se sigue exigiendo. «No aplica» no se ofrece sobre fechas que aún no llegan; cancelar sí. No aparecen las cumplidas, las que ya están en revisión ni las de un mes cerrado.
- **«Sin plan en el período» (F132).** El reporte de gestión y su Excel ya no dicen «En desviación» cuando no había nada planificado en los meses elegidos. Esas filas, y las retiradas, no salen al filtrar por «Cumple meta» ni por «En desviación». La sugerencia de la evaluación anual tampoco las cuenta como metas incumplidas.
- **«Fijar meta por faena» (F130).** Ya no se ofrece en las actividades con fechas propias y el servidor la rechaza con una explicación. Una meta antigua se puede borrar.
- **Avance por eje de una versión reemplazada.** Deja el mínimo anual a la versión que llega a diciembre, igual que el indicador. De las cifras de referencia cambió una: Salud, en la versión reemplazada del programa de prueba, pasó de 92 a 78 planificadas (26 % a 31 %).

**Quién puede pedirlo.** Los permisos no cambiaron: sólo los roles de prevencionista y administrador pueden pedir «No aplica» o cancelar una fecha. La prevencionista de faena ve lo pedido, pero no puede pedirlo.

**Dos defectos que aparecieron al hacerlo, corregidos:**

- El servidor respondía «Instancia programada no encontrada» al pedirlo sobre una actividad sin submódulo de destino, como las que se cumplen con una constancia.
- Si el servidor rechazaba un desvío, el formulario borraba el motivo y volvía al primer tipo de la lista. Al reintentar se podía declarar otra cosa. También pasaba en los desvíos por semana.

| Revisión | Resultado |
|---|---|
| PGlite: 28 archivos que usan estas vistas, el indicador, los cierres o las solicitudes | 718 pruebas en verde, 1 omitida |
| Unitarias de PDTP y su API | 62 archivos, 575 pruebas en verde |
| Unitarias relacionadas (se superponen en parte con las anteriores) | 27 archivos, 527 pruebas en verde, 3 omitidas |
| `npm run typecheck`, `npm run lint` y compilación de producción | En verde |
| E2E: pedir y retirar desde la fila (nueva), revisión de «No aplica», desvíos, evaluación anual, atrasadas, flujo, obligaciones, asignación, cierre del mes, revisión a mitad de año y, aparte, reporte de gestión | 39 en verde |
| Recorrido en Chromium a 1366 y 390 px: pedir, ver y retirar en las dos vistas; reporte del año y de febrero a marzo; su Excel a 1366 px | Correcto, sin errores de consola ni desborde |
| Accesibilidad (axe, WCAG 2.2 AA) del diálogo, la planilla y el reporte, a 1366 y 390 px | 0 violaciones en lo nuevo; 1 anterior a la rama (ver abajo) |

- **Un choque entre specs, corregido.** `pdtp-no-aplica-revision` usaba la N°78 y la N°79 del mismo programa que `pdtp-asignacion-nominal` y `pdtp-cierre-mes`: si corrían a la vez, fallaba. Ya pasaba en `main`. Ahora usa la 84 y la 85.
- **Sin corregir.** En la vista anual, «Ver programa y responsables» y «ejecuciones con evidencia» quedan a 23,4 px uno del otro y el mínimo es 24. Viene de `main`.

## «Registrar ejecución» conserva lo escrito (F133)

Si se olvidaba adjuntar el archivo, o el servidor rechazaba por otra razón, la cantidad volvía a 1, la observación se borraba y el archivo se soltaba. El reintento podía registrar otra cantidad. Pasaba en los tres diálogos de la planilla que se envían de esa forma, y se corrigió en todos:

| Diálogo | Antes, tras un rechazo | Ahora |
|---|---|---|
| Registrar ejecución | Cantidad en 1, sin observación ni archivo | Todo sigue puesto |
| Asignar a… | La persona se veía desmarcada, pero seguía en la lista que se envía | La casilla muestra lo que se envía |
| Retirar desvío | Sin motivo | El motivo sigue escrito |

Si se corta la señal al enviar, los tres avisan dentro del diálogo en vez de mostrar la página de error.

| Revisión | Resultado |
|---|---|
| Cuatro pruebas de componente escritas antes del arreglo | Fallaban las cuatro; ahora pasan |
| Unitarias de PDTP y de los hooks | 64 archivos, 553 pruebas en verde |
| `npm run typecheck`, `npm run lint` y compilación de producción | En verde |
| E2E: evidencia (con un caso nuevo: olvidar el archivo), asignación, desvíos, cierre del mes, revisión a mitad de año, registro desde el teléfono y propio, «No aplica» | 37 en verde |
| Navegador a 1366 y 390 px: registrar sin archivo y sin señal; asignar sin señal | Todo lo escrito sigue puesto; axe sin violaciones en «Registrar ejecución»; sin errores de consola fuera del corte de señal |

«Retirar desvío» sólo se comprobó con pruebas de componente.

## Retiradas, contenido mínimo, título y salto al campo (F125 a F128)

- **Actividad retirada (F125).** «Registrar» y «Declarar desvío» sólo aparecen si hubo semanas exigibles antes del retiro, y sus formularios ofrecen únicamente esos meses y semanas. «Asignar a…» no se ofrece. La meta por faena tampoco se ofrece en un período retirado, y ahora el servidor también la rechaza.
- **Contenido mínimo (F126).** Junto a «Falta» y «Verificar» hay un botón «Ya está en el programa» que deja elegir la actividad que lo cubre. La fila pasa a «Incluido» y dice cuál es. Al enviar a revisión, el servidor comprueba que la actividad siga vigente y lo deja en el historial como declarado por quien envió. No se interpretan títulos y sigue sin impedir el envío.
- **Título del programa (F127).** Se lee completo a 1366 px, en borrador y activo. Acortar el rótulo del RE-36, que era la idea inicial, no bastaba: el título seguía cortado aun sin ese botón. Los botones tienen ahora un tope de ancho y envuelven. Salieron de la barra el buscador, que en esta página no filtraba nada, y el aviso de la faena, que repetía el selector de la página.
- **Salto al campo en el RE-20 (F128).** Se confirmó en el navegador: «Ver todo» y «Terminar el informe preliminar» abrían el bloque y dejaban el cursor en el botón. Ahora el cursor queda en el campo y el campo a la vista.

**Límites de la respuesta del contenido mínimo:**

- Se guarda en el navegador de quien la escribe hasta que envía a revisión. Otra persona, u otro computador, no la ve antes.
- La detección automática sigue siendo por el N° del programa base. Un programa creado desde cero que llegue a esos números (el primero es el 56) puede decir «Incluido» sin serlo. Es anterior a esta rama.

**Un defecto que se detectó al probar, corregido.** La consulta del título de la actividad fallaba con dos actividades en la misma revisión de catálogo, y la página del programa mostraba «Algo salió mal». Sólo pasaba en el uso nuevo de F126; las consultas anteriores no estaban afectadas. Tiene prueba de regresión.

| Revisión | Resultado |
|---|---|
| Antes del arreglo, en el navegador | F125 ofrecía «Registrar» y «Asignar»; F126 decía «Falta»; F127 mostraba 128 de 245 px del título; F128 no enfocaba |
| Unitarias de PDTP, incidentes, `lib/prevention`, creador y cabecera | 240 archivos, 2.615 pruebas en verde. Tras los últimos arreglos se repitieron 53 archivos, 761 pruebas |
| PGlite: planilla, ciclo de vida, cierres, vínculos, creación y texto | 14 archivos, 414 pruebas en verde |
| `npm run typecheck`, `npm run lint` y compilación de producción | En verde |
| E2E: 14 specs del PDTP y `reflow-anchos`, antes del último ajuste de la animación | En verde |
| E2E del RE-20 completo y de la creación de actividades, sobre la versión final | 43 en verde |
| Navegador a 1366 y 390 px: título, contenido mínimo, actividad retirada todo el año y desde julio | Correcto; sin errores de consola ni desborde; axe sin violaciones en el contenido mínimo ni en «Registrar ejecución» |

«Declarar desvío» y la meta en una actividad retirada se comprobaron sólo con pruebas de componente y de base de datos.

## Título de «Actividades» (F134)

A 1366 px, con más de una faena, el título se leía «Actividades del programa pr…». La barra superior repetía «Tu faena» al lado del selector de faena de la página. Ahora el aviso se oculta cuando ese selector está a la vista. Quien tiene una sola faena no ve el selector, así que conserva el aviso: es lo único que la nombra.

| Revisión | Resultado |
|---|---|
| Prueba de componente escrita antes del arreglo | Fallaba; ahora pasa. Otra fija que el aviso siga con una sola faena |
| Título en el navegador a 1366 y 1280 px, vista anual y semanal, con una y varias faenas | Completo, sin errores de consola |
| Unitarias de PDTP y de la barra superior | 69 archivos, 635 pruebas en verde |
| `npm run typecheck` y compilación de producción | En verde |
| E2E: creación (con este título agregado al caso de 1366 px), atrasadas, contexto de ida y vuelta, asignación | 24 en verde |

De paso se midieron 15 páginas del PDTP a 1366 y 1280 px. Sólo quedaba cortado el título del panel principal, que se corrigió después (F135).

## Título del panel principal (F135)

«Panel de cumplimiento SG-SST» se cortaba por 18 px a 1366 px y por 104 a 1280. La barra superior ofrecía ahí «Filtrar en esta página», pero el panel son mosaicos y gráficos: no hay lista que filtrar y escribir no hacía nada. Se oculta en esa página, igual que en Inicio y en el panel de Mantención. Los tres botones siguen iguales. (Al corregirlo se dejó el filtro en las listas del PDTP dando por hecho que lo usaban; no era así, ver F136.)

| Revisión | Resultado |
|---|---|
| Prueba escrita antes del arreglo | Fallaba; ahora pasa |
| Título en el navegador a 1280, 1366, 1440 y 1920 px, con el administrador y con un usuario de una faena | Completo, sin errores de consola |
| Unitarias de PDTP y de la barra superior | 69 archivos, 636 pruebas en verde |
| `npm run typecheck` y compilación de producción | En verde |
| E2E que pasan por el panel: creación (con este título agregado al caso de 1366 px), plantillas y Excel, transición anual, contexto de ida y vuelta, registro en móvil, anchos, teclado y zoom 200 % | 90 en verde |

**A 1024 px.** Con los tres botones en una fila, al título le quedaban 159 de los 233 px que necesita. Entre 1024 y 1279 px «Nuevo programa» baja ahora a una segunda fila; la barra crece de 72 a 84 px. Con dos botones, o desde 1280 px, no cambia nada.

| Revisión | Resultado |
|---|---|
| Título en el navegador a 1024, 1152, 1279, 1280 y 1366 px, con el administrador y con un usuario de una faena | Completo, sin errores de consola. A 1024 px tiene 284 px; con una barra de desplazamiento simulada de 17 px, 267 |
| Unitarias de PDTP, barra superior y cabecera | 70 archivos, 638 pruebas en verde |
| `npm run typecheck` y compilación de producción | En verde |
| Las mismas E2E, con un caso nuevo a 1024 px | 91 en verde |

## Títulos a 1024 px (F136)

Ocho de las 15 páginas del PDTP medidas cortaban su título a 1024 px. Eran tres causas y se corrigió cada una:

- **Un buscador que no buscaba.** «Filtrar en esta página» sólo lo leen dos páginas del PDTP: Acciones y el Centro de vinculaciones. En las demás no hacía nada y ocupaba unos 230 px. Queda sólo en esas dos.
- **Un título obligado a una línea.** Entre 1024 y 1279 px, en toda la plataforma, el título que no cabe usa una segunda línea en vez de cortarse. El aviso «Tu faena» sigue igual.
- **Los botones de la ficha del programa.** A ese ancho tienen un tope menor (320 px), para que un nombre como «Programa de trabajo preventivo 2027» quepa entero.

**Lo que cuesta.** Donde el título pasa a dos líneas la barra crece, casi siempre de 72 a 96 px. Con una faena elegida, la ficha de un programa activo ordenaba sus siete botones en cuatro filas (154 px); se redujo después, ver «Menos botones en la ficha». Desde 1280 px el título sigue en una línea.

| Revisión | Resultado |
|---|---|
| Pruebas escritas antes del arreglo (buscador y título) | Fallaban; ahora pasan |
| Páginas del PDTP a 1024 y 1280 px con el administrador, y a 1024 con un usuario de una faena | Ningún título cortado |
| Las 239 pantallas sin parámetros que muestran título, a 1024 px, con el administrador | Cortados: de 81 a 3. Nada se desborda y no hay errores de consola. 70 barras más altas |
| Unitarias de PDTP, barra superior y cabecera | 70 archivos, 638 pruebas en verde |
| `npm run typecheck` y compilación de producción | En verde |
| E2E de la barra, anchos, teclado, zoom, tableros, inspecciones, MIPER, accesibilidad y PDTP, con un caso nuevo que recorre diez páginas a 1024 px | 423 en verde |

## Tres títulos más cortos (F137)

A 1024 px no cabían ni en dos líneas. El usuario aprobó los nombres nuevos el 22-12-2026:

| Página | Antes | Ahora |
|---|---|---|
| `/mantencion/catalogos` | Catálogos: marcas, talleres, conductores, tipos y aceites | Catálogos de Mantención |
| `/prevencion/indicadores` | Indicadores de seguridad y salud en el trabajo | Indicadores de SST |
| `/prevencion/privacidad/auditoria` | Auditoría de accesos sensibles | Auditoría de accesos |

El nombre cambia también en la pestaña del navegador y mientras la página carga. Lo que salió del título sigue a la vista: las pestañas nombran cada catálogo, y las descripciones hablan de seguridad y salud ocupacional y de datos sensibles (esta última se retocó). El menú no cambia.

| Revisión | Resultado |
|---|---|
| Las 239 pantallas sin parámetros que muestran título, a 1024 px, con el administrador | Ningún título cortado, sin desbordes ni errores de consola |
| Unitarias de las tres páginas, la barra y la navegación | 28 archivos, 314 pruebas en verde |
| `npm run typecheck` y compilación de producción | En verde |
| E2E de anchos (con estas tres páginas agregadas), catálogos, talleres, indicadores, privacidad, navegación y zoom | 88 en verde |

## Menos botones en la ficha del programa

Pedido por el usuario el 22-12-2026. Dos botones pasan al menú «⋯», en todos los anchos:

- **Importar Excel**, sólo con el programa activo: ahí se usa rara vez y era el botón más llamativo. En un borrador sigue a la vista, porque antes nadie lo encontraba.
- **Aprobar ejecuciones**: en los borradores ya estaba en el menú. La página avisa cuántas esperan y enlaza a aprobarlas, con o sin faena elegida (ver la sección siguiente); «Aprobaciones» sigue además en el menú lateral.

Se quedan a la vista «Cerrar mes», «Descargar RE-36» y «Descargar para fiscalización (Excel)» (PRG-15), y «Crear revisión v+1», que sólo aparece cuando hace falta.

| Programa activo con faena, a 1024 px | Antes | Ahora |
|---|---|---|
| Sin problemas pendientes (simulado ocultando «Crear revisión v+1») | no se midió | 2 filas, 82 px |
| Con «Crear revisión v+1» | 4 filas, 154 px | 3 filas, 118 px |

| Revisión | Resultado |
|---|---|
| Unitarias de PDTP y de la barra, con dos pruebas nuevas del menú | 70 archivos, 638 pruebas en verde |
| `npm run typecheck` y compilación de producción | En verde |
| Navegador a 390, 1024, 1280 y 1366 px: menú, diálogo de importación y foco de vuelta en «⋯» | Correcto, sin errores de consola ni desbordes |
| E2E de la ficha: importación, ciclo de vida, cierre de mes, revisión, aprobación, creación, flujo, móvil y anchos | 68 en verde |

## Aviso de ejecuciones por aprobar sin faena elegida

Pedido por el usuario el 22-12-2026. La ficha sólo avisaba con una faena elegida, así que al abrir el programa no se veía que hubiera trabajo esperando.

| Situación | Título del aviso | Quién puede aprobar |
|---|---|---|
| Con faena elegida (sin cambios) | 2 ejecuciones esperan aprobación en esta faena | Los nombra |
| Sin faena, persona con todas las faenas | 4 ejecuciones esperan aprobación, sumando todas las faenas | Pide elegir una faena |
| Sin faena, persona con algunas faenas | 3 ejecuciones esperan aprobación, sumando tus faenas | Pide elegir una faena |

- **Mismo número que la bandeja.** El aviso cuenta con el alcance de la sesión, igual que la bandeja que enlaza. Se retiró un segundo conteo que hacía lo mismo.
- **Sin nombres cuando no hay faena.** La lista mezclaría personas de faenas distintas y nombraría a quien no puede aprobar esas ejecuciones.
- **El enlace «Aprobar ejecuciones»** sigue apareciendo sólo a quien tiene el permiso.

| Revisión | Resultado |
|---|---|
| Unitarias de PDTP y `components/prevention`, con cinco pruebas nuevas del aviso | 80 archivos, 839 pruebas en verde |
| PGlite: el conteo coincide con la lista en cuatro alcances; cierres de mes | 2 archivos, 130 pruebas en verde |
| `npm run typecheck` y compilación de producción | En verde |
| E2E de la ficha, aprobaciones, evidencia, cierre de mes y flujo, con un caso nuevo | 24 en verde |
| Navegador a 390 y 1366 px, con pendientes en tres faenas | Administrador: 4 en el aviso y 4 en la bandeja. Jefe de faena con dos faenas: 3, sin la ajena. Sin desbordes ni errores de consola |

**Encontrado al revisar (F138).** Por debajo de 640 px el botón «⋯» medía 18 × 44 px, menos que los 24 px de ancho que pide WCAG 2.2 (2.5.8). Es del componente compartido `OverflowTrigger` y ya estaba así antes de esta rama. Corregido en la revisión completa de la sección siguiente.

## Revisión completa del PDTP

Pedida por el usuario el 22-12-2026: revisar de una vez todas las pantallas del programa, en teléfono y escritorio, con los distintos perfiles, y corregir todo junto. Sin migraciones ni cambios en la huella firmada.

### Lo que estaba mal

| Pantalla | Qué pasaba | Ahora |
|---|---|---|
| Cerrar mes | Volver a cerrar un mes cerrado borraba su firma, la entrega al CPHS y el aviso | Primero hay que reabrirlo |
| Catálogos | Se podía cambiar la hoja de un programa firmado, que forma parte de lo firmado | Sólo se cambian plantillas y borradores |
| Ficha | «Fijar meta por faena» no abría nada | Abre su diálogo |
| Ficha | «Crear revisión» creaba un borrador con un clic | Pide confirmación |
| Aprobaciones | La evidencia no decía a qué semana ni a quién correspondía; en el teléfono los botones quedaban fuera de la vista | Un renglón por semana, con su evidencia, quién registró y sus botones, también en el teléfono |
| Aprobaciones | Ofrecía aprobar registros sin respaldo, que el servidor siempre niega | Sólo ofrece rechazar y dice por qué |
| Aplicabilidad | Con 25 trabajadores o menos decía que el Comité Paritario «no aplica», pero la actividad seguía contando y no se podía excluir | Lo dice y permite excluirla en un borrador |
| Aplicabilidad | Con el programa vigente ofrecía cambios que el servidor rechaza | Sólo ofrece lo que se puede cambiar |
| Obligaciones y ficha | «Ir a aprobar» llevaba a «Sin acceso» a quien no aprueba | Dice que espera aprobación |
| Ejecución | No mostraba faena, estado ni evidencia | Los muestra |
| Actividades | La jefa no tenía «No aplica», «Reprogramada» ni «Fijar meta», que sí tenía en la ficha | Las mismas opciones en las dos |
| Actividades, semana | No avisaba lo pendiente en otras semanas del mes | Dice cuántas quedan y lleva a verlas |
| Avance por objetivo | Agrupaba por la guía de cada actividad, casi un grupo por actividad | Agrupa por los objetivos del programa; sin objetivos asignados no se muestra |
| Editor | Una actividad importada pedía confirmar cuándo se realiza y guardar no la confirmaba | Guardar la confirma |
| Evaluación anual | Se podía firmar sin actividades y sin confirmar | Exige actividades y pide confirmación |
| Excel del reporte | Los enlaces apuntaban a una dirección interna del servidor | Llevan a la actividad en la plataforma |

También se corrigió, sin cambiar reglas:

- **Tablas y tarjetas:** nombres de actividad cortados, fechas partidas en tres líneas, columnas fuera de la vista a 1024 px y registros del año plegados bajo cada actividad.
- **Textos:** se reemplazaron términos internos («mecanismo de acreditación clasificado», «conector operativo», «re-anclada», «heredado», «override») y fechas o estados sin traducir.
- **Botones:** los repetidos en cada fila dejan de ser verdes; «Descargar para fiscalización» pasa al menú «⋯» bajo 1280 px.
- **Avisos:** la tarjeta de la MIPER ya no dice «Completa» si no hay riesgos que cubrir y pliega las faenas sin pendientes; quien sólo puede mirar ve «Ver qué falta» y no «Resolver lo que falta».
- **Botón «⋯» en el teléfono (F138)** y título cortado a 1366 px (F139).

Una revisión independiente (Opus, sin editar) encontró siete defectos en estas correcciones, H1 a H7. Los siete se corrigieron, cada uno con su prueba.

### Verificación

| Comprobación | Resultado |
|---|---|
| Typecheck y lint de los 214 archivos cambiados | Sin errores |
| Pruebas unitarias | 586 archivos, 14.034 aprobadas; tras los últimos retoques de pantalla se repitieron las del PDTP y `components/prevention`: 98 archivos, 1.007 aprobadas |
| PGlite (PDTP, constancias, cola de trabajo y catálogos) | 89 archivos, 1.644 aprobadas, 1 omitida; después sólo cambiaron pantallas |
| Recorrido en navegador | 8 perfiles, 31 rutas y 4 anchos (390, 768, 1024 y 1366 px): 992 mediciones sin errores de carga, consola ni red, sin fallas de axe y sin desborde horizontal |
| Recorrido sobre la versión final | 3 perfiles, 12 rutas cambiadas y 3 anchos: 108 mediciones, con el mismo resultado |
| E2E (`pdtp-*`, anchos, accesibilidad y preparación de Prevención) | 390 aprobadas y 2 fallidas en la corrida en paralelo; las 2 pasan después, como se explica abajo |
| `pdtp-reporte-gestion` y `pdtp-registro-propio`, aparte | 3 de 3 y 2 de 2 |

Las dos que fallaron en paralelo:

- `pdtp-lifecycle-approvals` buscaba la tabla de aprobaciones, que ahora es una lista. Se actualizó la prueba y pasa 6 de 6 con la base recién sembrada.
- `pdtp-transicion-anual` usa el programa 2025, que otra prueba modifica al mismo tiempo. Sola pasa 4 de 4. La interferencia entre las dos sigue ahí.

Lo que no se comprobó:

- El aviso de Aplicabilidad para faenas con 25 trabajadores o menos no se vio en el navegador, porque ninguna faena de la base de prueba tiene dotación cargada. Lo cubren pruebas unitarias.
- A 1024 px, el título de la ejecución se corta si el nombre de la actividad es muy largo.
- Las suites completas quedan para el CI.

## Avisar un rechazo, quién declara un desvío y aprobar varias a la vez

Las tres propuestas que dejó la revisión completa, aprobadas por el usuario el 22-12-2026. Sin migraciones ni cambios en la huella firmada.

| Tema | Antes | Ahora |
|---|---|---|
| Rechazo | A quien registró no le llegaba nada: se enteraba si volvía a mirar | Aviso en la campana, sin correo, con el motivo, quién lo rechazó y un enlace a su semana |
| Corregir lo rechazado | El formulario no decía por qué se había rechazado | «Registrar» abre en la semana rechazada y muestra el motivo |
| Caso a demanda rechazado | Volvía a «Pendiente» sin explicación | La fila dice «Se rechazó el reporte» y el motivo |
| Declarar un desvío | Quien podía registrar en una faena lo declaraba en cualquier actividad | La misma regla que «Registrar»: las de su cargo o las que tiene asignadas. Prevención, todas las de sus faenas |
| Retirar un desvío | Cualquiera de la faena retiraba el de otra persona | Sólo quien lo declaró, o quien administra el programa (jefa de prevención y administrador) |
| Aprobar | Semana por semana | Se marcan varias de una misma faena y se aprueban con un clic |

Cómo funciona la aprobación de varias:

- Llevan casilla sólo las semanas que muestran su evidencia. Quedan fuera las propias, las de cantidad 0, las que no tienen respaldo y las que exigen escribir un motivo: ésas se deciden una por una.
- Cada semana pasa por las mismas reglas y deja el mismo registro que al aprobarla sola. Si una no se puede (alguien la resolvió antes, o el mes se cerró), las demás quedan aprobadas y la pantalla dice cuál faltó y por qué, aunque la lista quede vacía.
- Al marcar una, las de otras faenas se bloquean y la barra explica cómo elegirlas. Si ninguna faena tiene dos semanas que juntar, las casillas no aparecen.
- Se aprueban hasta 100 a la vez; sobre eso, la barra dice cuántas desmarcar.
- La fila dice la cantidad cuando no es 1. Antes, quien aprobaba no veía que era 0 y que no sumaba cumplimiento.

El enlace del aviso depende de la persona: quien usa la planilla llega a su semana en Actividades; quien sólo deja constancias, a Constancias; un caso a demanda, a su bandeja. No se avisa lo que llegó desde otro módulo: aunque la fila lleve el autor del hecho de origen, esa persona no lo registró en el PDTP ni puede corregirlo ahí. El diálogo de rechazo dice en cada caso si alguien recibirá el aviso.

La prevencionista de faena declara desvíos en todas las actividades de sus faenas, como ya podía registrar, pero retira sólo los suyos.

De paso, la campana en escritorio se cierra al abrir un aviso, en toda la plataforma: antes quedaba encima de la página de destino, como no ocurría en el teléfono.

**Sin cambio:** rechazar un «No aplica» sigue sin avisar a quien lo pidió. Lo aprobado cubre las ejecuciones.

### Comprobación

| Revisión | Resultado |
|---|---|
| `npm run typecheck`, compilación de producción y lint de los archivos cambiados | En verde |
| Unitarias: carpeta PDTP y sus dos archivos de acciones | 76 archivos, 770 pruebas en verde |
| Unitarias: Constancias, campana y avisos | En verde, corridas antes de los dos últimos ajustes de texto, que no las tocan |
| PGlite: las suites que aprueban, rechazan, declaran desvíos o leen la planilla | En verde. Dos pruebas antiguas buscaban el mensaje con «submitted» y se alinearon con el nuevo |
| E2E: lote, evidencia y aprobación, registro propio, ciclo de vida, desvíos, «No aplica», creación y a demanda | 32 de 32 en verde sobre la compilación final |
| Accesibilidad (axe) de las rutas del PDTP y de Constancias | 14 de 14 en verde, antes de esos dos ajustes de texto |
| Recorrido a 390 y 1366 px: elegir, aprobar, fallo parcial, rechazar, campana y volver a la semana | Sin errores de consola ni de red |

Una revisión independiente de sólo lectura encontró ocho defectos en la primera versión, todos corregidos:

1. Avisaba también lo que llegó desde otro módulo.
2. Si fallaba una parte del lote, lo anunciaba como éxito, y los motivos se perdían cuando la lista quedaba vacía.
3. La selección conservaba semanas que ya habían salido de la lista.
4. El diálogo de rechazo prometía un aviso que a veces no se enviaba.
5. «Esta semana se rechazó» seguía apareciendo en una semana ya cubierta por otro registro.
6. La pantalla no decía el máximo de 100.
7. Dos registros a demanda de la misma semana se llamaban igual.
8. Faltaban pruebas de esos casos.

El recorrido final sumó dos arreglos: el motivo de una semana ya rechazada mostraba el nombre interno del estado, y lo que llegó de otro módulo ofrecía «Rechazar y devolver» sin tener a quién devolverlo.

**Sin correr:** las suites completas del repositorio. Las cubre el CI.

## Verificación del formulario

| Revisión | Resultado |
|---|---|
| `npm run typecheck`, `npm run lint` y compilación de producción sobre `8c6e2ac5b` | En verde |
| Unitarias de las carpetas tocadas (`452ce921b`) | 442 archivos, 4.473 pruebas en verde |
| Unitarias tras los últimos arreglos (`8c6e2ac5b`): PDTP, capacitación, `lib/prevention` y el creador | 162 archivos, 1.805 pruebas en verde |
| PGlite: creación y texto, configuración, vínculos, cobertura, patrones en lote, importación, planilla (`452ce921b`) | 7 archivos, 286 pruebas en verde |
| E2E sobre `df17f2af3`: todos los `pdtp-*`, `densidad-kpi*`, `matriz-estados` y `accessibility` | 414 en verde, 1 omitida por diseño, 1 falla por interferencia entre specs (ver abajo) |
| E2E sobre `8c6e2ac5b`: creación, vinculación, ajustes anuales, objetivos, planificación, flujo, habilitación, aprobaciones, `densidad-kpi` y `matriz-estados` | 70 en verde, 1 omitida por diseño, 0 fallas |
| Accesibilidad (axe, WCAG 2.2 AA) de la lista y del formulario en blanco, con errores y contestado, a 1366 y 390 px (`8c6e2ac5b`) | 0 violaciones |

- **La falla de la E2E.** `pdtp-reporte-gestion` espera una tabla vacía al filtrar «En desviación». Mientras corría, `pdtp-registrar-movil` había insertado sus actividades de prueba en el mismo programa. Corrido solo, pasa 3 de 3. Ninguno de los dos specs se tocó en esta rama; puede repetirse en el CI si coinciden.
- **Sin correr:** las suites completas del repositorio (`test:fast`, `test:pglite`, `test:e2e`). Las cubre el CI.

## Antes de desplegar

El defecto alto ya existía, así que en producción podía haber actividades con semanas planificadas de más. Esta consulta, de sólo lectura, las lista. **Se ejecutó en producción el 22-12-2026, con autorización: 0 filas.** No hay nada que corregir.

El defecto sigue en producción hasta desplegar esta rama: editar allí una actividad con fecha propia puede crear un caso. Conviene repetir la consulta justo antes del despliegue.

```sql
BEGIN TRANSACTION READ ONLY;
SELECT p.year, p.version, p.status AS programa, a.program_id, a.n, a.id, a.status,
       a.schedule_definition->>'kind' AS tipo,
       count(*) AS celdas, sum(s.planned_quantity) AS cantidad_en_celdas,
       (SELECT count(*) FROM pdtp_scheduled_instances i
         WHERE i.activity_id = a.id AND i.status NOT IN ('cancelled','not_applicable')) AS ocurrencias
FROM pdtp_activities a
JOIN pdtp_programs p ON p.id = a.program_id
JOIN pdtp_activity_schedule s ON s.activity_id = a.id AND s.year = p.year AND s.planned_quantity > 0
WHERE jsonb_typeof(a.schedule_definition) = 'object'
  AND a.schedule_definition->>'kind' IS DISTINCT FROM 'legacy_grid'
GROUP BY p.year, p.version, p.status, a.program_id, a.n, a.id, a.status, a.schedule_definition
ORDER BY p.year, a.program_id, a.n;
ROLLBACK;
```

Si aparece alguno:

- En un **borrador**, se limpian al volver a guardar la actividad.
- En un programa **activo o firmado**, corregirlas cambia el indicador y la huella: hay que decidirlo caso a caso.
