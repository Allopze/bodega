# Reportes de turno: bloques por tipo de equipo, resto de la letra y fallas (2026-12-16)

Rama `feat/reportes-turno-letra-fallas` sobre `main` (`cb8de336b`). Los tres primeros commits:

- `89df848e5`: el acoplado, el ampliroll y las filas de cargador sólo aparecen si corresponden al
  tipo del equipo.
- `23ea4bc8e`: segunda lectura por página («detalle»): operador, área, control de mantención,
  observaciones y solucionado. Además, las observaciones se cruzan con las filas del papel.
- `c7fcb740a`: lo solucionado completa el comentario de una falla, y la cola deja de contar como
  «por revisar» las filas exclusivas en blanco.

Pedido del usuario: «si el report es de la H-14, es innecesario que salgan las opciones de
acoplado; el report debe automatizarse aún más, debe extraer la letra manuscrita y las fallas».

## Causa de lo del acoplado

La revisión ya ocultaba los bloques condicionales según el tipo del equipo, pero sólo si la
versión **aprobada** de la plantilla lo declara (`appliesToVehicleTypes`). Eso llegó con la v03, y
producción corre la v02 (según la memoria del proyecto; no se volvió a consultar producción). A
una grúa horquilla le salían Normal/Falla/N.A. del acoplado, del ampliroll y de rotor, garra,
link, orugas y balde. Un tachado de «no aplica» sobre garra y balde (papel de la H-16 del 04-12)
llegaba como dos fallas propuestas.

Ahora la carga de papeles usa los tipos de la definición vigente cuando la aprobada no los declara
(`sectionVehicleTypesOf`). Esos bloques no puntúan ni tienen ítems obligatorios en ninguna
versión, así que omitirlos no deja el reporte incompleto.

## Mediciones sobre los 56 papeles reales (`reports/`, fuera del repo)

| Qué | Resultado |
| --- | --- |
| Mosaico del encabezado tras el refactor | Idéntico byte a byte en las 56 páginas (sha256 antes y después) |
| Columna del acoplado usada (≥ 8 filas con marca) | En ninguna de las 56: como máximo 6 marcas sueltas |
| Páginas con observaciones escritas | 38 de 56 |
| Tinta del renglón vacío (operador o área) | Hasta 0,015: la «J» de un nombre del renglón de arriba baja hasta él |
| Tinta del área escrita más corta | 0,031. Umbral elegido: 0,02 |
| Renglones del encabezado no ubicados por el peine | 7 de 56, todas fotos torcidas. Ahí no se filtra por tinta |
| Preparar el mosaico del detalle | ~80 ms por página, entre 90 y 160 KB |

El recorte del detalle lleva los rótulos impresos dentro de cada pedazo. En una foto con la hoja
ondulada (20-11, pág. 2), la extrapolación desde la tabla se corre un renglón entero en el
encabezado y deforma la mitad izquierda del control de mantención.

## Verificación

- `npm run typecheck`: salida 0. ESLint de lo tocado: sin avisos.
- Vitest: 193 pruebas en verde.
  - `detail-read` (16 casos, con frases reales de los papeles).
  - `paper-reader-client` (23).
  - Revisión, cola y página de Reportes de turno (87).
  - Piezas puras de la carga (20).
  - El resto de `inspection-forms` (47), sin cambios de comportamiento.
- PGlite: 28/28.
  - `prevention-paper-header-reads-pglite` (13, 5 nuevos): lee las dos partes con un solo
    análisis, filtra por tinta, a una página con el encabezado ya leído sólo le lee el detalle,
    y devuelve a la cola sin gastar intento si el proveedor deja de atender.
  - `prevention-paper-intake-pglite` (15, 1 nuevo): el conteo de la cola.

### Navegador

Montaje:

- Base E2E desechable `bodega_e2e_letra` (:55432) y `next dev` en :3031.
- Plantilla **v02 aprobada**, recuperada de la historia del repo (`a4925c89a^`), como en
  producción.
- Grúas H-4, H-12, H-13, H-15 y H-16 (`grua_horquilla`) y un camión en «Faena E2E».
- Lector falso local con la API de llama-server. Responde, por la huella de cada mosaico, lo que
  dicen los papeles, transcrito a mano. **Ningún dato salió de la máquina.**
- Se subieron por la pantalla `Report De Equipos 07-12-2026.pdf` (4 páginas) y
  `report 23-11-2026.pdf` (7). El lector falso recibió exactamente los mosaicos calculados fuera de
  línea.

| Caso | Resultado |
| --- | --- |
| Cola mientras lee | «Leyendo la letra» hasta que terminan las dos lecturas |
| H-4 (07-12, pág. 2) | Llegan propuestos equipo, fecha, turno, área, operador, horómetros, 34 litros y observación, cada uno con «Leído del papel». Sólo «Estado del camión / maquinaria», sin acoplado ni bloques exclusivos |
| Falla de la H-4 | Tableros en Falla con el comentario «Código de falla = #522736-4». Cierre «Operativo con observaciones» |
| Registro de la H-4 con la v02 | INSP con las 19 filas comunes, ninguna respuesta en acoplado ni exclusivos, y el hallazgo abierto «Tableros de instrumentos. — Código de falla = #522736-4» |
| H-16 (07-12, pág. 3) | Área sin tinta: no se propone. Término vacío, con su aviso. La observación «problemas de arranque» queda en el texto: no es una fila |
| KPL-133 (07-12, pág. 1) | No está en la faena: «Se leyó «KPL-133», pero no calza». Al elegir un camión aparece el ampliroll, no las filas de cargador, y el acoplado queda plegado hasta «Mostrar la columna del acoplado» |
| H-15 (23-11, pág. 3) | Alarma de retroceso, que la grilla no decidió, se propone en Falla con su aviso. Carrocería en Normal se resalta: «Las observaciones dicen «vidrio trizado frontal»». Neumáticos en Falla: «Solucionado en el turno: Neumáticos 50%» |
| Conteo de la cola | Las grúas pasan de «6 filas por revisar» a 0 o 1 |
| Teléfono (390 px) | Cola y revisión sin desborde horizontal |
| Consola y red | Sin errores de consola ni respuestas ≥ 400 |

## Medición con Claude Opus 5.5 (autorizada por el usuario)

- **Montaje:** las 56 páginas por el mismo camino que la app (`prepareDetail` →
  `transcribeDetailMosaic`), con la llave del `.env.local` cargada sin leerla. Se comparó contra
  una transcripción hecha a mano antes de ver las respuestas.
- **Qué se mandó:** sólo los mosaicos del detalle: bloque del operador y el área, control de
  mantención, observaciones y solucionado.
- **Resultado** (historial de la faena simulado con las otras páginas):
  - Operador: 47 bien, 3 casi, 4 mal y 2 vacíos bien. «Casi» incluye la misma persona con el
    apellido completo.
  - Área: 46 bien, 1 casi, 0 mal y 9 vacíos bien.
  - Control: 14/14, sin inventados ni omitidos. Hubo 5 dudosos también para una persona.
  - Observaciones: presencia 56/56 y similitud media 0,981.
  - Solucionado: 2/2.
- **Las fallas:** el cruce sacó las 42 filas en falla esperadas y 1 de más, por un renglón mal
  leído. Los términos se ajustaron con estas mismas páginas, así que la cifra es optimista para
  frases nuevas.
- **Primera pasada:** sin corregir ortografía, el modelo copiaba las faltas y el cruce coincidía
  en 41/56. Se cambió el texto de la consulta para corregir lo libre (no nombres ni números), y el
  cruce pasó a tolerar una letra en raíces de 6 o más.
- **Ajuste a lo ya usado en la faena:** nombre de pila + inicial del apellido + inicial final, o
  el mismo apellido. Áreas con hasta 40 % de ediciones si los números coinciden.
- **Tiempo y costo:** 91 s las 56 páginas con 4 en paralelo (3 a 11 s cada una). Unos US$1,25 por
  pasada (≈US$0,02 por página). Se hicieron dos pasadas.
- **Sonnet 5.5 con razonamiento bajo** (misma consulta y referencia, pedido del usuario):
  - Operador: 48 bien, 4 casi, 2 mal.
  - Área y control: igual que Opus.
  - Observaciones: similitud 0,953, con 4 bajo 0,85. Cambia palabras ilegibles por otras
    plausibles («pedal de acelerador» por «acercamiento»).
  - Fallas: 40 de 42, sin ninguna de más.
  - Tiempo: 38 s las 56 (mediana 2,3 s por página).
  - Costo: ≈US$0,46 por pasada.
  - Para el texto libre conviene Opus.
- **Sonnet 5.5 con razonamiento alto** (misma consulta y referencia):
  - Operador: 47 bien, 3 casi, 4 mal, igual que Opus.
  - Área: igual que Opus. Control: 13/14 (un «779» leído «119» en la foto ondulada).
  - Observaciones: similitud 0,966, con 2 bajo 0,85 (las dos «pedal de acelerador»).
  - Fallas: 42 de 42, sin ninguna de más.
  - Tiempo: 45 s las 56 (mediana 2,4 s por página).
  - Costo: ≈US$0,48 por pasada.
  - Queda muy cerca de Opus a un tercio del costo. La diferencia está en el texto libre.
- **Sonnet 5.5 con razonamiento máximo:**
  - 4 de 56 páginas se cortaron por largo: el pensamiento se comió los 16.000 tokens de la
    respuesta. Por eso pierde 4 de las 42 fallas.
  - Tiempo: 633 s las 56 (mediana 25 s, máximo 117 s por página).
  - Tokens: 313 mil de salida, ≈US$3,47 por pasada.
  - En las 52 leídas: operador 46 bien, 1 casi, 3 mal; área y control sin errores; observaciones
    con similitud 0,984.
  - No conviene.
- **Tope de respuesta:** con la API de Anthropic la lectura pasó a streaming, con tope de 64.000
  (commit `10bc15fd3`). Sin streaming, el plazo de la conexión corre durante toda la
  generación. Command Code queda igual porque no se probó.
- **Opus 5.5 con razonamiento alto** (dos pasadas con el tope nuevo, pedido del usuario):
  - Fallas: 42 de 42 exactas, las dos veces.
  - Observaciones: similitud 0,983 y 0,978.
  - Operador: 3 y 4 mal (sin contar la misma persona con el apellido completo).
  - Área: 1 y 0 mal. Control: 13/14 y 14/14.
  - Tiempo: 98 y 96 s las 56 (mediana 6 s por página).
  - Costo: ≈US$1,30 por pasada, 31 mil tokens de salida.
  - Frente a Opus medio cuesta un 5 % más. Las diferencias caben en lo que varía una corrida a
    otra.
- **Opus 5.5 con razonamiento xhigh** (pedido del usuario):
  - Fallas: 42 de 42 exactas. Observaciones: similitud 0,982.
  - Operador: 3 mal. Área: 0 mal. Control: 13/14.
  - Tiempo: 143 s las 56 (mediana 8 s, máximo 22 s por página).
  - Tokens y costo: 48 mil tokens de salida, ≈US$1,65.
  - Lee igual que alto, más lento y un 27 % más caro.

## Encabezado con Claude Opus 5.5 alto (pedido del usuario)

Se transcribió de nuevo el encabezado de las 56 páginas: la transcripción del 2026-12-10 se
perdió con el scratchpad de esa sesión. Opus 5.5 alto lo leyó en 66 s, por ≈US$0,53, y se aplicaron
las reglas de la app.

- **Total sobre 277 datos:** 220 bien, 51 vacíos que corresponden (el papel no trae un valor
  válido), 5 vacíos que hay que teclear y 1 mal («20-10» por «30-10»).
- **Equipo y turno:** sin errores.
- **Horómetros:** exactos en la lectura cruda, 98 de 98.
- **Regla nueva de fecha:** se agregó «3011-26» (día y mes pegados). Antes se descartaba.

## Registro automático de las páginas limpias (pedido del usuario)

Pedido: «haz que se registren solas las páginas limpias». Las reglas, a nombre de quién queda y
cómo se apaga están en `docs/deploy/LECTOR_MANUSCRITO.md` («Registro automático de las páginas
limpias»).

- **Qué es limpia.** La leyó Claude y no queda nada que decidir: equipo y fecha leídos, con
  reporte programado ese día; todo lo escrito propuesto; operador y área conocidos en la faena;
  todas las filas con una marca clara y ninguna en Falla; sin observaciones (salvo «Sin novedad»);
  y lo que exige la versión aprobada.
- **Cómo se registra.** Lo hace la cola en segundo plano, al terminar la lectura, por
  `registerIntakePage` en modo `auto`. Sólo completa el reporte programado. Queda a nombre de quien
  subió el papel, con sus permisos de hoy, y la inspección dice «Cerrada sola».
- **Lo que ve la persona.** En la cola, «Comprobando si se registra sola» mientras se decide y «Se
  registró sola» en Registrados. En la revisión, «No se registró sola» con la lista de motivos.
- **Interruptor.** En «Lector de letra» (sólo con Claude) y `PAPER_READER_AUTO_REGISTER=off`.
- La lógica pura de la revisión pasó de `app/(app)/mantencion/reportes-turno/_lib/review-form.ts`
  a `lib/services/prevention-inspections/paper-intake-form.ts`, porque el servidor arma el mismo
  formulario.

### Estimación con los 56 papeles

Se corrió con la lectura de marcas de la app, lo que leyó Opus 5.5 alto y la regla nueva.
Supuestos: todos los equipos tenían su programado y la faena conocía a los operadores y áreas de
las otras páginas.

- Según mi transcripción, 18 páginas están limpias. Las otras 38 traen fallas marcadas u
  observaciones, así que van siempre a una persona.
- **Se registran solas 7 con la v03 y 3 con la v02 (prod).** Las 10 están entre las 18 limpias, y
  ninguna se registra con un dato distinto de lo escrito (fecha, equipo, horómetros, operador,
  área, filas).
- La primera versión de la regla buscaba palabras de falla en las observaciones, y registraba
  la p04 del 07-12: «Máquina queda pegado pedal de acercamiento» no trae ninguna. Por eso ahora
  cualquier texto en observaciones o solucionado va a una persona, salvo un «Sin novedad» o
  parecido.
- Lo que más frena a las limpias son las filas sin una marca clara (8 de las 11 que quedan). Sigue
  la fecha escrita fuera de rango (3: «4/11/26» en un papel del 04-12, por ejemplo). Después, tinta
  en el control o en las observaciones que el modelo no leyó (3).

### Verificación

- **Pruebas unitarias:**
  - `paper-intake-auto.test.ts` (10): la página limpia, cada motivo y lo que muestran la cola y la
    revisión.
  - `detail-read.test.ts`: lo que cuenta como «nada que informar».
  - `paper-reader-settings.test.ts`: el interruptor y `PAPER_READER_AUTO_REGISTER`.
  - Cola, página y revisión.
- **PGlite** (`prevention-paper-header-reads-pglite.test.ts`, 5 casos nuevos):
  - Una página limpia leída con Claude se registra sola en el programado, a nombre de quien la
    subió, con revisión «Cerrada sola» e historial.
  - Una con falla queda para revisar con su motivo.
  - Leerla otra vez borra la decisión.
  - Quien sube sin permiso de registrar la deja para revisar.
  - Apagado no decide nada; al encenderlo, la ya leída se registra en la corrida siguiente.
- **Navegador**, sobre la base desechable `bodega_e2e_letra` con una API de Anthropic falsa en
  `:18081` (`ANTHROPIC_BASE_URL`), que devuelve lo que Opus 5.5 alto leyó de verdad en cada página.
  No salió nada a Anthropic.
  - La p05 del 23-11 (H-4) se registró sola en el programado `INSP-2026-0901`: revisión «Cerrada
    sola», a nombre de quien subió la página. Opus había leído «RL-4», y la app lo corrigió a H-4
    por el horómetro.
  - En Registrados se ve «Se registró sola», y la revisión dice «Esta página se registró sola».
  - La p04 del 07-12 quedó pendiente, con los motivos a la vista: sin programado para ese día,
    operador nuevo, la observación del pedal, falta el turno y faltan las tres firmas (v02).
  - El interruptor aparece encendido en «Lector de letra».
  - A 390 px no hay desborde. No hubo errores de consola ni respuestas ≥ 400.
- `npm run typecheck`, lint de lo tocado, 215 pruebas unitarias de la zona y 33 PGlite: en verde.

## Pendiente y riesgos

- **Registro automático:**
  - Se midió con Opus 5.5 alto y la v02/v03 en una base desechable, no en prod.
  - En prod corre la v02, que exige turno, área, horómetros y tres firmas: según la estimación,
    se registraría sola 1 de cada 19 páginas. Con la v03 aprobada, 1 de cada 8.
  - Una faena sin reportes registrados no tiene operadores conocidos, así que ninguna página se
    registra sola hasta que alguien revise las primeras.
  - Queda a nombre de quien subió el papel: el historial y la inspección dicen que se registró
    sola, pero la ejecución figura como suya.

- **El detalle no se midió con el modelo local (Qwen3-VL-2B).** Con Claude se midió arriba. Con el
  2B local, el texto libre y los nombres pueden llegar con más errores. Todo llega como propuesta
  con «Leído del papel: confírmalo con la foto».
- El encabezado con Claude se midió con una transcripción nueva y las reglas calibradas con el
  modelo local. No se recalibraron: con Opus alto dejan 1 error en 277.
- Son **dos consultas por página**. Con el lector local, el tiempo de lectura casi se duplica; con
  un proveedor externo, el costo también. Con proveedor externo ahora sale el nombre del
  operador; el diálogo «Lector de letra» y `docs/deploy/LECTOR_MANUSCRITO.md` lo dicen.
- Con la v02, una página sin turno, área, término o alguna de las tres firmas sigue sin poder
  registrarse. Eso lo resuelve aprobar la v03, que no es parte de este cambio.
- La ficha de la inspección en Prevención no cambió: con la v02 sigue mostrando el acoplado sin
  responder.
- La cola sigue contando como falla una marca en un bloque exclusivo (el tachado de la H-16 en
  garra y balde), porque no sabe el tipo del equipo. La revisión de una grúa ya no la muestra ni
  la registra.
- Deploy sin migraciones. Lo que se lee va en `extraction.detail` de cada página. Las páginas
  pendientes con el encabezado ya leído se toman solas para leerles el detalle.
