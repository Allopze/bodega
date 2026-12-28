# Lector de letra manuscrita (Reportes de turno)

Cuando un supervisor sube las fotos de los Reportes de Equipos en
**Mantención › Reportes de turno**, la app lee en segundo plano lo escrito a
mano en cada página y lo deja propuesto en la pantalla de revisión. La persona
confirma o corrige mirando la foto; nada se registra sin su confirmación.

Son dos lecturas por página, cada una con su recorte:

- **Encabezado**: fecha, código del equipo, turno y horómetros de inicio y de
  término (la que se midió el 2026-12-10, sin cambios).
- **Detalle** (desde el 2026-12-16): operador, área de trabajo, la tabla
  «Control de mantención» (HR/KM faltantes, horas de lavado, sopleteo y
  engrase, litros de combustible), las observaciones y lo solucionado durante
  el turno. Con las observaciones la revisión completa también **las fallas**:
  ver «El detalle y las fallas» más abajo.

Por omisión todo pasa dentro del servidor. La app recorta el encabezado y se lo
manda al servicio `lector-manuscrito` de `docker-compose.yml`: llama.cpp con el
modelo **Qwen3-VL-2B-Instruct** (Q4_K_M, licencia Apache-2.0). El servicio corre
sin puertos publicados y con `--offline`, así que las fotos de los reportes no
salen del servidor. Desde el 2026-12-10, la administración puede elegir otro
lector (ver «Elegir quién lee»).

`deploy:prod` lo instala y lo levanta solo. Con el lector apagado o sin
responder, la carga funciona igual que antes y el encabezado se teclea.

## Lo que se midió (2026-12-10)

Se midió con 56 páginas reales transcritas a mano, con este mismo recorte, el
mismo modelo y las mismas banderas. Las fotos y las transcripciones no están en
el repositorio porque tienen datos personales.

| Campo | Propuesto bien | Propuesto mal | Sin proponer |
| --- | --- | --- | --- |
| Fecha | 44 | 3 | 9 |
| Equipo | 53 | 2 | 1 |
| Turno | 40 | 0 | 16 |
| Horómetro inicio | 38 | 2 | 16 |
| Horómetro término | 39 | 1 | 16 |

- Cuando un valor leído no calza, se deja vacío en vez de proponerlo mal. Una
  fecha fuera de la ventana de 14 días, un equipo que no está en la faena o un
  horómetro que no cuadra con las lecturas conocidas del equipo quedan vacíos.
  La pantalla muestra lo que se leyó para que la persona lo revise en la foto.
- **Turno «B»**: 10 de las 56 páginas dicen «B», y la plantilla sólo tiene
  Día, Tarde y Noche. Esas páginas quedan sin turno propuesto hasta que la
  plantilla tenga esa opción. «D» se propone como Día y «N» como Noche.
- En la máquina de desarrollo (Oracle A1, ARM, 4 núcleos) tarda ~20 s por
  página y usa ~3,6 GB de RAM. **No se midió en el servidor de producción
  (x86).**
- Con la CPU ocupada por otras cosas, tarda bastante más. En la prueba del
  2026-12-10, `next dev` compilaba en la misma máquina mientras llama.cpp usaba
  4 hilos en 4 núcleos. Las páginas tardaron entre 36 y 161 s y una pasó el
  tope de 180 s. Esa página se volvió a intentar sola 5 minutos después y se
  leyó bien. Si en producción la app y el lector comparten núcleos, prueba
  `PAPER_READER_THREADS` por debajo del número de núcleos y mide antes de
  dejarlo así. Eso no se midió.

### El encabezado con Claude Opus 5.5 alto (2026-12-16)

Mismas 56 páginas, con una transcripción hecha de nuevo a mano antes de ver
las respuestas, y con las reglas de la app: la flota de la faena, la ventana de
fechas, el turno por inicial y los horómetros conocidos, simulados con las otras
páginas y sus fechas. Tres datos dudosos también para una persona no se
contaron.

| Campo | Bien | Vacío y corresponde | Vacío, hay que teclear | Mal |
| --- | --- | --- | --- | --- |
| Fecha | 49 | 2 | 3 | 1 |
| Equipo | 55 | 1 | 0 | 0 |
| Turno | 22 | 34 | 0 | 0 |
| Horómetro inicio | 53 | 2 | 1 | 0 |
| Horómetro término | 41 | 12 | 1 | 0 |
| **Total (277)** | **220 (79 %)** | **51 (18 %)** | **5 (2 %)** | **1 (0,4 %)** |

- **«Vacío y corresponde»:** el papel no trae un valor válido. Puede ser un
  turno en blanco, una «B» o un número en el renglón del turno, un término sin
  escribir, o un horómetro o una fecha escritos con un error evidente (por
  ejemplo, «04.11.26» en un papel del 03-12).
- **Lectura cruda:** los horómetros salieron exactos (98 de 98). El código del
  equipo salió exacto en 45 de 55, y las reglas lo dejan bien en las 55 con la
  flota de la faena y los horómetros conocidos.
- **El único error:** «20-10-26» leído donde el papel dice «30-10-26». Cae
  dentro de la ventana de fechas, así que se propone.
- **Tiempo y costo:** 66 s las 56 páginas, ≈US$0,53. Con el detalle, la página
  completa cuesta unos US$0,03.
- **Comparado con el local:** con Qwen3-VL-2B, el 2026-12-10, salieron 8 datos
  propuestos mal (3 %) con otra transcripción. Con Opus alto sale 1 (0,4 %).

## Lo instala el deploy

`npm run deploy:prod` lo deja andando sin pasos a mano. Al final, después de
que la app y el respaldo quedan arriba, el paso «Lector de letra manuscrita»
hace esto en el servidor:

1. Lee `PAPER_READER_URL` del `.env`. Si vale `off` (o apunta a otro lector),
   no hace nada.
2. Si el lector no está corriendo, revisa que el servidor tenga al menos
   4,5 GB de memoria disponible (`PAPER_READER_MIN_FREE_MB`). Si no los tiene,
   no lo levanta: mejor sin lector que producción sin memoria.
3. Corre `install-paper-reader-model`. La primera vez baja el modelo
   (≈1,9 GB) de Hugging Face y verifica el sha256 de cada archivo. Las veces
   siguientes termina en segundos.
4. Levanta `lector-manuscrito`. La imagen de llama.cpp está fijada por digest.
   Si no cambió nada, no la recrea ni recarga el modelo.
5. Espera hasta 3 minutos a que la app vea el lector en `/health`.

Ese paso nunca revierte la release ni pone el deploy en rojo, porque la app no
depende del lector. Si algo falla, el deploy termina con un **AVISO** que dice
qué pasó, y el próximo deploy lo reintenta. El primer deploy tarda unos minutos
más por la descarga, y el servidor tiene que llegar a `huggingface.co` y a
`ghcr.io`.

`deploy:dev` no lo levanta: el entorno de pruebas comparte la máquina con
producción y dos lectores serían ~7 GB de RAM. Si hace falta probarlo ahí, usa
`DEV_PAPER_READER=1 npm run deploy:dev`, que exige igual la memoria disponible.

La app apunta por defecto al servicio local (`http://lector-manuscrito:8080`).
Si no responde, se comporta como apagada: no marca «Leyendo la letra» y el
encabezado se teclea. Cuando el lector vuelve, la próxima subida, o abrir la
cola o una revisión, lee las páginas pendientes.

Para comprobarlo después del deploy, sube una página en Reportes de turno. En
la cola aparece la marca «Leyendo la letra» mientras se lee. Al abrir la página
ya leída, los campos vienen llenos con la nota «Leído del papel: confírmalo con
la foto».

A mano, desde la carpeta del compose en el servidor:

```bash
docker compose --profile lector run --rm install-paper-reader-model
docker compose --profile lector up -d lector-manuscrito
docker compose --profile lector logs --tail=50 lector-manuscrito
```

## Elegir quién lee

Hasta el 2026-12-18 era un botón de Reportes de turno; se movió a
Administración porque es configuración del sistema. Ahora está en
**Administración › Integraciones › Lector de letra**
(`/admin/lector-letra`, visible sólo con `admin:config`, que también exigen la
página y sus acciones). Ahí se ve la configuración vigente y, con
«Configurar», se elige:

- **Quién lee**: el modelo local (el de siempre), la **API de Anthropic** o
  **Command Code** (su Provider API, `https://api.commandcode.ai/provider`).
- **Modelo**: con Anthropic, todos los de la cuenta que leen imágenes y dan
  salida estructurada, del más nuevo al más antiguo (desde el 2026-12-28; antes
  era una lista fija de cuatro y un modelo nuevo no se podía elegir). Salen de
  su API (`/v1/models`) con la llave guardada y quedan una hora en memoria. Sin
  llave, o si la API no responde, se ofrece la lista de partida de
  `paper-reader-options.ts`, de donde salen también los precios. Con Command
  Code, una lista de modelos con imágenes más el catálogo vivo de la cuenta
  (`/v1/models`), con búsqueda. Los modelos Claude
  (y los que el catálogo marque así) van por `/messages` con el SDK de
  Anthropic; el resto por `/chat/completions`.
- **Razonamiento**: bajo, medio, alto, muy alto o máximo
  (`output_config.effort` en Anthropic; `reasoning_effort` en
  `/chat/completions`). Con Command Code también «el del modelo». Con
  Anthropic se ofrecen sólo los niveles que acepta el modelo elegido; si el
  guardado no lo acepta, la lectura va sin nivel, porque la API rechazaría la
  consulta entera.
- **Lo recomendado con Anthropic** (desde el 2026-12-16): Claude Opus 5.5 con
  razonamiento alto. Es lo que rige si nadie elige otra cosa, y el diálogo lo
  trae preseleccionado. Ver «Lo medido del detalle» más abajo. Opus 5.6 y
  Sonnet 5.6 se pueden elegir, pero no se han medido contra las 56 páginas.
  Opus 5.6 exige además que la cuenta de Anthropic acepte retener los datos 30
  días; una cuenta con retención cero recibe un error al leer.
- **Lectura automática**: el interruptor de siempre.

También se puede configurar en el `.env` del servidor (tabla de «Variables»).
Como en las demás integraciones, **lo guardado en la plataforma gana** y el
`.env` rige en cada campo que nadie haya guardado. El diálogo dice de dónde
viene cada valor. Guardar sin cambiar nada no copia el `.env` a la plataforma.
Un valor del `.env` se cambia en la pantalla guardando otro, no dejándolo
vacío: vacío conserva lo vigente.

Las llaves guardadas en la plataforma se cifran con el llavero de la app
(`DTE_SETTINGS_KEYRING`) y nunca vuelven al navegador; la auditoría dice qué llave cambió, nunca su
valor. Sin llavero no se pueden guardar llaves. «Restaurar la configuración del
servidor» borra todo lo guardado y vuelve el lector local.

**Qué sale del servidor** con un lector externo: sólo los dos mosaicos de
cada página. El del encabezado lleva los cinco renglones recortados. El del
detalle lleva el bloque del operador y el área (con la faena y los
horómetros, que van en los mismos renglones), la tabla de control de
mantención y los bloques de observaciones y solucionado. Ahí va el nombre del
operador. Nunca salen la página completa ni las firmas. Son dos consultas por
página y cada una se cobra a la cuenta del proveedor.

«Probar conexión» no lee ninguna página. Con Anthropic consulta el modelo
(`/v1/models/<id>`). Con Command Code revisa el catálogo y manda una consulta
de una palabra, porque el catálogo es público y responde aunque la llave sea
falsa.

Si un proveedor externo no atiende (red, 429, 5xx), la página vuelve a la cola
sin gastar intento y la corrida se detiene. Después de 3 aplazamientos, la
falla cuenta como intento, para que una página no trabe la cola.

**Las reglas que validan lo leído se calibraron con Qwen3-VL-2B.** Con otro
modelo, mídelo contra las transcripciones antes de confiar en las propuestas
(ver «Cambiar de modelo»). Cada lectura guarda `provider` y `model`.

Si se elige un lector externo, el servicio local sigue corriendo y ocupando
memoria. Para liberarla, pon `PAPER_READER_URL=off` (el lector externo no
depende de esa URL) y detén el servicio como se indica abajo.

## Apagarlo

Pon `PAPER_READER_URL=off` en el `.env` del servidor y recrea `app`. No lo dejes
vacío: el respaldo no guarda variables vacías, y un restore lo volvería a
encender. Con `off`, el deploy tampoco lo levanta. Para liberar la memoria:

```bash
docker compose --profile lector stop lector-manuscrito
```

Si el lector se cae, las páginas quedan en cola sin gastar intentos. Si responde
pero falla con una página, cada lectura (encabezado y detalle) tiene 3
intentos. Si fallan los 3, la revisión dice «No se pudo leer parte de la letra»
y lo que falte se teclea. Si una lectura tarda más de 5 minutos, la revisión
deja de esperar y pide completar lo que falte mirando la foto.

## El detalle y las fallas (2026-12-16)

El recorte del detalle (`detail-fields.ts`) no corta campo por campo como el
del encabezado. Cada pedazo lleva adentro sus rótulos impresos (OPERADOR, ÁREA
DE TRABAJO, AC. MOTOR… LITROS, OBSERVACIONES, SOLUCIONADO). En las fotos con la
hoja curvada, la extrapolación desde la tabla se corre hasta un renglón (medido
sobre las 56 páginas), y con el rótulo a la vista el modelo sigue sabiendo qué
es cada cosa.

Lo que no tiene tinta no se propone, aunque el modelo transcriba algo:

- El operador y el área se miden en sus renglones. Umbral 0,02: un renglón
  vacío mide hasta 0,015, porque la «J» de un nombre del renglón de arriba baja
  hasta él, y el área escrita más corta («CMPC») mide 0,031. Si los renglones
  no se ubican (7 de las 56 páginas, todas fotos torcidas), no se filtra.
- El control, las observaciones y lo solucionado usan la tinta que ya midió la
  subida.

El área se ajusta a las ya registradas en reportes de la faena cuando calza con
pocas ediciones. El operador no se escribe: se elige de la lista de personas,
con lo leído como primera opción (ver «Operador, saliente y supervisor» más
abajo). Las horas del control quedan como HH:MM y los litros y HR/KM como
número.

**Las fallas.** La tabla NORMAL/FALLA la sigue leyendo la grilla de la subida.
Las observaciones se parten en trozos, y cada trozo se asigna a la fila del
papel que nombra (`detail-read.ts`, términos por fila: «espejo» y
«retrovisor» van a Espejos, «código de falla» a Tableros de instrumentos, etc.).
En la revisión:

- Una fila marcada FALLA recibe como comentario lo que la observación dice de
  ella. Por ejemplo, «Código de falla = #522736-4» en Tableros de instrumentos.
- Una fila que la grilla no pudo decidir y que la observación da por mala
  («Alarma de retroceso mala») se propone en Falla, resaltada para confirmarla.
- Una fila en Normal que la observación da por mala conserva el Normal, pero
  se resalta con el aviso.
- Lo que no es una fila del papel («cadena de levante holgada», «problemas de
  arranque») queda en las observaciones.

Además, el acoplado, el ampliroll y las filas de cargador sólo aparecen si
corresponden al tipo del equipo. La regla es la de la plantilla v03, y rige
aunque la versión aprobada sea la v02. El acoplado se pliega si el papel no lo
trae.

### Lo medido del detalle (2026-12-16, Claude Opus 5.5)

Se leyeron las 56 páginas reales con la API de Anthropic, por el mismo camino
que la app, con el razonamiento del modelo. El resultado se comparó con una
transcripción hecha a mano antes de ver la respuesta. Para el ajuste del
operador y del área se usó como historial de la faena lo que traen las otras
páginas, igual que harán los reportes ya registrados.

| Campo | Bien | Casi | Mal | Vacío y bien |
| --- | --- | --- | --- | --- |
| Operador | 47 | 3 | 4 | 2 |
| Área de trabajo | 46 | 1 | 0 | 9 |

- **Operador:** «casi» incluye una diferencia de dos letras o menos y un caso
  con la misma persona escrita con el apellido completo. Los 4 mal son
  apellidos mal leídos en letra muy desordenada (otro apellido u otra inicial).
  No se ajustan a propósito: otra inicial puede ser otra persona.
- **Control de mantención:** 14 de 14 valores bien, ninguno inventado ni
  omitido. Otros 5 son dudosos también para una persona y no se contaron
  (un «61» que puede ser «81», un visto en una casilla de hora).
- **Observaciones:** las 37 con texto se leyeron y las 19 vacías quedaron
  vacías. Similitud media con la transcripción: 0,981 (33 de 37 sobre 0,95).
- **Solucionado:** 2 de 2.
- **Las fallas:** el cruce con las filas sacó las 42 filas en falla que dicen
  las observaciones y una de más. La de más viene de un renglón muy desordenado
  que el modelo leyó como otra cosa. Los términos del cruce se ajustaron con
  estas mismas páginas, así que con frases nuevas puede rendir menos.
- **Tiempo y costo:** de 3 a 11 s por página, 91 s las 56 con 4 en paralelo.
  Unos US$1,25 las 56 páginas (≈US$0,02 por página) sólo por el detalle.

Comparado con otras configuraciones, con la misma consulta, los mismos mosaicos
y la misma transcripción. En Opus 5.5, «El del modelo» es razonamiento medio;
en Sonnet 5.5, alto. Opus alto se corrió dos veces para ver cuánto varía entre
corridas iguales.

| | Opus 5.5 alto (2 pasadas) | Opus 5.5 medio | Sonnet 5.5 alto | Sonnet 5.5 bajo |
| --- | --- | --- | --- | --- |
| Operador mal (misma persona y casi aparte) | 3 y 4 | 4 | 4 | 2 |
| Área mal | 1 y 0 | 0 | 0 | 0 |
| Control de mantención | 13/14 y 14/14 | 14/14 | 13/14 | 14/14 |
| Observaciones (similitud media) | 0,983 y 0,978 | 0,981 | 0,966 | 0,953 |
| Fallas que saca el cruce | 42 de 42 exactas, las dos veces | 42 de 42 y 1 de más | 42 de 42 exactas | 40 de 42 |
| Tiempo por página (mediana / máximo) | 6 s / 16 s | 5,5 s / 12,7 s | 2,4 s / 8,7 s | 2,3 s / 3,8 s |
| Costo de las 56 páginas | ≈US$1,30 | ≈US$1,24 | ≈US$0,48 | ≈US$0,46 |

- **Opus alto contra medio:** cuesta un 5 % más y tarda lo mismo. En lo
  demás, las diferencias caben en lo que varía una corrida a otra. Lo único
  que se repite es que saca las fallas exactas.
- **Opus 5.5 muy alto (xhigh):** lee igual que alto.
  - Fallas: 42 de 42 exactas. Observaciones: similitud 0,982.
  - Operador: 3 mal. Área: 0 mal. Control: 13/14.
  - Tiempo: 8 s por página, hasta 22 s.
  - Costo: ≈US$1,65 las 56, un 27 % más que alto sin ganancia medible.
- **Sonnet, con cualquier razonamiento:** lee «pedal de acelerador» donde el
  papel dice «pedal de acercamiento», en las dos páginas que lo traen. Opus lo
  lee bien.
- **Sonnet bajo:** además cambia «vidrio trizado» por «brazo frizado» y pierde
  dos fallas.
- **Sonnet alto:** cuesta casi lo mismo que el bajo y saca las 42 fallas
  exactas.
- **Diferencias:** entre Opus y Sonnet alto son de una o dos páginas, poco para
  56. Lo constante es que Opus copia mejor el texto libre.
- **Sonnet 5.5 con razonamiento máximo no conviene** (medido con el tope de
  16.000; desde el 2026-12-16 la API de Anthropic va por streaming con tope de
  64.000, y no se volvió a medir):
  - En 4 de las 56 páginas, las de letra más desordenada, gastó pensando los
    16.000 tokens de la respuesta y no alcanzó a contestar. En la app, esas
    páginas quedan como lectura fallida, se reintentan y cada intento se cobra.
  - Tardó 25 s por página (hasta 2 minutos) y costó ≈US$3,47 las 56: más que
    Opus.
  - En las 52 que sí leyó, el texto salió el más fiel de todos (similitud
    0,984).
  - En «Lector de letra», mejor «El del modelo» o «Alto». Con Opus 5.5,
    «Alto» cuesta casi lo mismo que «El del modelo» (medio).

En la primera pasada el texto pedía transcribir sin corregir. El modelo
copiaba las faltas del papel («parabriza», «paribrisas no fuciona», «Código
Fallo»), y el cruce coincidía sólo en 41 de 56 páginas. Ahora se pide corregir
la ortografía evidente de lo libre, sin tocar nombres ni números, y el cruce
tolera una letra en las raíces largas: coincide en 55 de 56.

**El detalle no se midió con el modelo local (Qwen3-VL-2B).** Antes de confiar
en él con ese modelo, compara las primeras páginas con la foto. Cada lectura
guarda `provider`, `model` y la versión del recorte (`DETAIL_READER_VERSION`).

## Registro automático de las páginas limpias (2026-12-16)

Con Claude (API de Anthropic) como lector, una página **limpia** se registra
sola apenas terminan sus dos lecturas, por el mismo camino que la revisión
(`registerIntakePage`): completa el reporte programado del equipo y día y adjunta
la foto. Lo que no está limpio queda en Pendientes, y la revisión dice por qué
(«No se registró sola»).

Una página está limpia si se cumple todo esto:

- La leyó Claude (encabezado y detalle). Con el lector local o Command Code no
  aplica: no se midieron contra los papeles.
- Se leyeron el equipo y la fecha, la fecha no es posterior a hoy y el equipo
  tiene un reporte **programado sin registrar** ese día. Nunca crea un reporte
  nuevo, así que no duplica un día.
- Todo lo escrito quedó propuesto: un horómetro que no cuadra o un renglón con
  tinta que no se pudo leer la dejan para revisar. El turno rotativo («A», «B»,
  «C») no la frena: la plantilla no tiene dónde guardarlo y la persona también
  lo deja en blanco.
- El operador leído calza **sin dudas** con una persona de la faena en la lista
  de personas: casi exacto (hasta un 20 % de las letras cambiadas, mínimo una) y
  sin otra persona a menos de dos letras. La inicial del segundo apellido
  cambiada pasa; un apellido mal leído, un homónimo o alguien de otra faena no:
  lo elige una persona. El área ya figura en reportes registrados de la faena;
  una nueva la confirma una persona la primera vez (con una faena sin historial,
  hasta que alguien revise las primeras).
- Todas las filas que le tocan al equipo tienen una marca clara y **ninguna
  está en Falla**. Las fallas siempre las ve una persona, porque levantan
  hallazgos y pueden dejar el equipo en «No operar».
- No trae observaciones ni nada solucionado en el turno, salvo un «Sin
  novedad», «S/O», «OK» o algo parecido. Lo que se escribe ahí casi siempre es
  un problema. En las 56 páginas, el único texto sin palabra de falla era una
  falla: «queda pegado el pedal de acercamiento».
- Cumple lo que exige la versión aprobada: en la v02, turno, área, operador,
  horómetros y las tres firmas.

**A nombre de quién.** Queda a nombre de quien subió la página, con sus permisos
de hoy: debe poder registrar reportes (`prevention:inspections:execute` e
`ingest`) en esa faena. Si no puede, la página queda para revisar. El historial
dice «registrado solo… lo leyó Claude y no traía fallas ni datos dudosos», y la
revisión de la inspección dice «Cerrada sola».

**Dónde queda la decisión.** En `extraction.autoRegister` de la página (sin
migración), con la versión de las reglas (`AUTO_REGISTER_VERSION`). Volver a
leer la página la borra y se decide de nuevo. Si cambian las reglas, las
pendientes se vuelven a evaluar.

**Cuántas se registran solas.** Se estimó con las 56 páginas reales, la lectura
de marcas de la app y lo que leyó Opus 5.5 alto. Se supuso que cada equipo tenía
su reporte programado y que la faena ya conocía a los operadores de las otras
páginas.

- Según la transcripción, 18 páginas están de verdad limpias. Las otras 38
  traen fallas marcadas u observaciones.
- Con la v03 se registran solas 7 y con la v02 (prod), 3. En ninguna se cuela un
  dato distinto de lo escrito.
- Las 11 limpias que quedan para revisar caen, sobre todo, por filas sin una
  marca clara (8). Además, 3 tienen una fecha escrita fuera de rango, 3 traen
  tinta en el control o en las observaciones que el modelo no leyó, 2 un
  horómetro que no cuadra, 1 un equipo ilegible y 1 un operador nuevo (una
  página puede tener varios motivos).
- Esta estimación es de antes de la lista de personas: el operador se comparaba
  con los nombres de reportes anteriores. Desde el 2026-12-16 se compara con el
  registro de trabajadores, que no se midió contra prod (ver la sección
  siguiente).

## Operador, saliente y supervisor: se eligen de una lista (2026-12-16)

En la revisión, el operador entrante, el saliente y el supervisor de turno no
se escriben: se eligen de una lista desplegable con búsqueda (el `Combobox` de
las personas del RE-20). Lo que se registra es el nombre de la persona en la
plataforma; el formulario manda su clave (`w:` trabajador, `u:` cuenta) y el
servidor la resuelve contra la misma lista (`resolveIntakePeople`). Una clave
que no está en la lista no se registra.

**Quiénes están.** Los trabajadores activos (`workers`) de las faenas que ve
quien revisa: los operadores están ahí, porque no tienen cuenta. Más las
cuentas activas asignadas a la faena de la página que no son ya uno de esos
trabajadores (por vínculo o por llamarse igual). Es el mismo registro que usa
la lista de operadores de Turnos de flota. Si alguien no aparece, hay que
registrarlo en Trabajadores (`/admin/trabajadores`).

**En qué orden.**

- Operador entrante: primero las personas más parecidas a lo escrito en el
  papel; después quienes operaron el equipo en sus últimos reportes; luego los
  de la faena con cargo de operador o conductor, los demás trabajadores y las
  cuentas; al final los de otras faenas.
- Operador saliente: el papel trae sólo su firma. Primero quienes operaron el
  equipo en sus últimos reportes (sin repetir al entrante). Se puede dejar
  «Sin nombre en el papel».
- Supervisor de turno: también sólo su firma. Primero quienes firmaron como
  supervisor los últimos reportes de la faena, después las cuentas de la faena.
  Sin elegir a nadie, su firma queda «Firma sin nombre en el papel».

**Qué llega elegido.** Sólo el operador entrante, y sólo si lo leído se parece a
una persona (hasta la mitad de las letras cambiadas) y le gana por letra y media
a la segunda. Bajo el campo se ve lo que se leyó, para compararlo con la foto.
Dos personas con el mismo nombre empatan: no llega nadie elegido y la lista
muestra a las dos con su cargo. El saliente y el supervisor nunca llegan
elegidos: el papel no trae su nombre.

**Cómo se compara.** Palabra por palabra y en el orden del papel, sin tildes ni
partículas (`paper-intake-people.ts`). El papel trae el nombre y el primer
apellido, a veces con la inicial del segundo; el registro, nombres y apellidos
completos. Por eso una palabra que el papel no trae casi no cuenta y una inicial
vale por la palabra que empieza con ella.

**Lo medido.** Con las 15 lecturas de operador que Opus 5.5 alto erró en las 56
páginas, más 3 que leyó bien, contra un registro inventado con apellidos
completos y homónimos parecidos:

- La primera opción de la lista fue la persona correcta en 17 de 18.
- Llegó elegida en 16, todas bien.
- El umbral estricto del registro automático aceptó 9, todas bien.
- La que falló fue «J.C. Medina», escrita «S.C.»: empató con un homónimo
  puesto a propósito y no llegó nadie elegido.

**Contra prod (2026-12-18).** Las 56 páginas de Santa Fe que esperan en prod,
leídas por Opus 5.5, contra el registro de trabajadores de prod. Los 7
operadores están cargados en su faena. A cada lectura se le asignó la persona
correcta mirando el papel. Una página trae el renglón del operador en blanco y
el modelo leyó la faena, pero la tinta medida ya la descarta. Sobre las 54
restantes:

| | Antes | Ahora |
| --- | --- | --- |
| Primera opción correcta | 54 | 54 |
| Llega elegida (todas bien) | 48 | 53 |
| Se registraría sola (todas bien) | 44 | 45 |

Dos ajustes lo explican:

- Una inicial antes del apellido es un nombre de pila: saltarla cuesta una
  letra, no media. Antes, dos iniciales y un apellido empataban con otras
  personas que llevan ese apellido como segundo.
- Al decidir a quién proponer, alguien de otra faena suma 2 letras. Antes, un
  apellido mal leído (otro apellido con la misma inicial) quedaba sin propuesta
  porque alguien de otra faena con el mismo nombre de pila quedaba a 0,6 letras.

Queda una sin elegido: el apellido llegó casi entero cambiado y quedó a una
letra de otra persona de la faena con el mismo nombre de pila, así que lo
correcto es no proponer a nadie. Igual es la primera opción de la lista.

**Apagarlo.** En «Lector de letra», el interruptor «Registrar solas las páginas
limpias» (sólo aparece con Claude). Desde el servidor, con
`PAPER_READER_AUTO_REGISTER=off`. Lo guardado en la plataforma manda sobre el
`.env`, y por defecto está encendido.

## Variables

| Variable | Dónde | Por defecto | Para qué |
| --- | --- | --- | --- |
| `PAPER_READER_URL` | `app` | `http://lector-manuscrito:8080` | URL del servicio; `off` lo apaga. |
| `PAPER_READER_TIMEOUT_MS` | `app` | `180000` | Tope por página. |
| `PAPER_READER_THREADS` | `lector-manuscrito` | `4` | Núcleos que usa llama.cpp. |
| `PAPER_READER_MEM_LIMIT` | `lector-manuscrito` | `5g` | Tope de memoria del contenedor. |
| `PAPER_READER_MODEL` | `lector-manuscrito` | `Qwen3VL-2B-Instruct-Q4_K_M.gguf` | Archivo del modelo en el volumen. |
| `PAPER_READER_MMPROJ` | `lector-manuscrito` | `mmproj-Qwen3VL-2B-Instruct-F16.gguf` | Proyector de visión en el volumen. |
| `PAPER_READER_PROVIDER` | `app` | (vacío = `local`) | `local`, `anthropic` o `commandcode`. |
| `PAPER_READER_AI_MODEL` | `app` | `claude-opus-5-5` | Modelo del lector externo. No confundir con `PAPER_READER_MODEL` (el GGUF local). |
| `PAPER_READER_EFFORT` | `app` | (vacío = `high` con Anthropic; el del modelo con Command Code) | `low`, `medium`, `high`, `xhigh` o `max`. |
| `PAPER_READER_ANTHROPIC_API_KEY` | `app` | — | Llave de la API de Anthropic. |
| `PAPER_READER_COMMANDCODE_API_KEY` | `app` | — | Llave de Command Code. |
| `PAPER_READER_AUTO_REGISTER` | `app` | (vacío = encendido) | `off` apaga el registro automático de las páginas limpias (sólo rige con Claude). |
| `PAPER_READER_MIN_FREE_MB` | quien corre el deploy | `4608` | Memoria disponible que exige el deploy para levantarlo. |
| `DEV_PAPER_READER` | quien corre `deploy:dev` | `0` | `1` lo levanta también en dev. |

## Cambiar de modelo

El modelo se puede cambiar copiando otros GGUF al volumen y usando
`PAPER_READER_MODEL` / `PAPER_READER_MMPROJ`. **Antes de usarlo, mídelo** contra
las transcripciones: en la comparación del 2026-12-10, Qwen3.5-4B no fue
significativamente mejor (83 % contra 80 %, p≈0,23) y GLM-OCR y LightOnOCR
fueron peores. Cada lectura guarda el nombre del modelo y la versión del
recorte (`HEADER_READER_VERSION`) junto al resultado. Así se puede saber qué
modelo leyó cada página.

## Dónde está el código

- `lib/services/inspection-forms/header-fields.ts`: endereza el encabezado,
  ubica cada campo, mide si tiene tinta y arma el mosaico que se manda al modelo.
- `lib/services/inspection-forms/paper-reader-client.ts`: la llamada a cada
  proveedor (prompt, esquema JSON, rutas de Command Code y «Probar conexión»).
- `lib/services/inspection-forms/paper-reader-settings.ts` y
  `paper-reader-options.ts`: la configuración guardada y las opciones de la
  pantalla.
- `lib/services/inspection-forms/header-read.ts`: normaliza lo leído y decide
  qué proponer: ventana de fechas, código de equipo más cercano de la flota de
  la faena, regla del turno y cuadre de horómetros con las lecturas conocidas.
- `lib/services/inspection-forms/detail-fields.ts`: el recorte y el mosaico
  del detalle, y la tinta del operador y del área. `prepare-page.ts` ubica la
  tabla una sola vez para los dos recortes.
- `lib/services/inspection-forms/detail-read.ts`: normaliza el detalle, arma su
  propuesta y cruza las observaciones con las filas del papel.
- `lib/services/prevention-inspections/paper-intake-people.ts`: a quién de la
  lista corresponde un nombre escrito y en qué orden sale cada lista (puro). La
  lista la arma `listIntakePeople` en `paper-intake.ts`.
- `lib/services/prevention-inspections/paper-intake-auto.ts`: qué página está
  limpia y por qué no (puro). Arma el formulario con
  `paper-intake-form.ts`, el mismo de la pantalla de revisión.
- `lib/services/prevention-inspections/paper-intake-auto-register.ts`: decide y
  registra las limpias a nombre de quien las subió; la cola lo llama al terminar
  cada página y al final de cada corrida.
- `lib/services/prevention-inspections/paper-header-reads.ts`: la cola en
  segundo plano. Guarda el resultado en `extraction.header` y
  `extraction.detail` de cada página, sin migración. Las páginas que ya tenían
  el encabezado leído se toman igual, y sólo se les lee el detalle.
