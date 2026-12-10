# Reportes de turno: lector local de la letra del encabezado (2026-12-10)

Rama `feat/reporte-equipos-carga-lote`. Al subir el Reporte de Equipos en papel, cada página queda
en cola y un modelo de visión **local** lee en segundo plano lo manuscrito del encabezado: fecha,
código del equipo, turno y horómetros de inicio y término. La revisión lo trae propuesto y la
persona lo confirma con la foto al lado. Nada sale del servidor. El modelo es Qwen3-VL-2B
(Apache-2.0) en llama.cpp, en el servicio `lector-manuscrito` de docker-compose. Guía de
encendido: `docs/deploy/LECTOR_MANUSCRITO.md`.

## Lo medido

Se usaron las mismas 56 páginas reales y transcripciones de la comparación de modelos. Las
páginas están en `reports/` y las transcripciones en el scratchpad. Ninguna se versiona porque
tienen nombres y firmas.

- **Paridad del recorte.** Los 56 mosaicos que arma la app (`header-fields.ts`) son idénticos
  byte a byte a los del experimento, y la tinta por campo también. Preparar una página tarda
  ~2,4 s.
- **Modelo oficial.** Se usaron los GGUF oficiales de Qwen en Hugging Face, con sha256 fijado en
  el instalador. Rinden lo mismo que los de Ollama: 222 campos crudos bien y, con las
  validaciones del experimento, 218 bien, 15 mal y 47 vacíos. Cada página tarda ~20-24 s en la
  A1 (4 núcleos ARM) y el proceso usa 3,6 GB de RAM.
- **Cliente de la app contra el servidor real.** 4 de 4 respuestas son idénticas a las de la
  medición.
- **Con las reglas de la app** se armó la propuesta para cada página. La flota es la de la faena
  y la regla del turno es D→Día y N→Noche. Los horómetros conocidos se simularon con las otras
  páginas y sus fechas.

| Campo | Propuesto bien | Propuesto mal | Sin proponer |
| --- | --- | --- | --- |
| Fecha | 44 | 3 | 9 |
| Equipo | 53 | 2 | 1 |
| Turno | 40 | 0 | 16 |
| Horómetro inicio | 38 | 2 | 16 |
| Horómetro término | 39 | 1 | 16 |
| **Total (280)** | **214 (76 %)** | **8 (3 %)** | **58** |

- 10 de los 16 turnos sin proponer son papeles con «B», que la plantilla no tiene como opción
  (Día, Tarde o Noche). Si se cuentan, la app queda igual que el experimento (~224) y comete
  menos errores (8 contra 13-15).
- Los dos errores de equipo («21-4» y «11-4» leídos como H-14 en vez de H-4) no tienen arreglo:
  el horómetro de esas páginas también se leyó mal, así que no hay con qué desempatar.
- Ajuste encontrado en la medición: la ventana de horómetros simétrica dejaba pasar a un equipo
  vecino (H-16 por H-13). Después, una lectura vieja o con la fecha equivocada abría demasiado la
  ventana. Ahora el horómetro se compara sólo con la lectura más cercana antes del papel y la más
  cercana después, en la dirección en que avanza.

## Verificación

- `npm run typecheck` (salida 0) y `eslint` de todos los archivos tocados (salida 0).
- Vitest:
  - `header-read` (25 casos): normalización, ventana de fechas, regla del turno, horómetros con
    fecha, estado de la lectura y propuesta con los casos reales de error.
  - `paper-reader-client` (5 casos): lo que se manda a llama-server y cómo falla.
  - Cola y formulario de la revisión (30 casos): marca «Leyendo la letra», prellenado y
    `applyHeaderSuggestion` sin pisar lo tecleado.
  - Respaldo: whitelist y paridad con el compose. Workflow de deploy (61 casos).
- PGlite, 20/20:
  - `prevention-paper-header-reads-pglite`, nuevo, 7 casos: lee y guarda, la revisión propone con
    la fecha del papel, descarta un horómetro que no calza con la telemetría y un campo sin
    tinta, no gasta intentos con el lector caído, apagado no dispara nada, 3 reintentos con
    espera, retoma una lectura colgada y una página sin tabla falla de una vez.
  - `prevention-paper-intake-pglite` (13 casos) sigue en verde.
- `docker compose config` con los perfiles `lector` y `backup` resuelve sin errores.
- Navegador: ver la sección siguiente.

## Navegador

Montaje:

- Chromium contra `next dev` en :3024 y una base E2E desechable `bodega_e2e_lector`, ya borrada.
- `PAPER_READER_URL` apuntaba a un `llama-server` local con los GGUF oficiales y las mismas
  banderas del compose.
- Se subió un PDF real de 4 páginas del 07-12 a una faena de prueba con la flota del experimento.
- Las capturas quedan fuera del repositorio porque muestran los papeles.

| Qué | Resultado |
| --- | --- |
| Revisión recién abierta | Aviso «Leyendo la letra del encabezado» y campos vacíos |
| Cola mientras se lee | Marca «Leyendo la letra» en las 4 páginas. Desaparece al terminar |
| Revisión abierta de una página (H-4) | Se completó sola unos 42 s después de abrirla: equipo, Día, horómetro de inicio y la fecha con «Leído del papel: confírmalo con la foto.» |
| Lo tecleado antes de que llegue la lectura | El término escrito a mano (99999) se conservó y no se pisó |
| Página con horómetros ilegibles («12 d 92», «12 496-3») | Se dejan vacíos y la nota dice «Se leyó «…», pero no calza: revísalo en la foto.» |
| Página de H-16 con telemetría de 760 h el día anterior | Inicio 761 propuesto. Turno y término sin tinta, así que quedan vacíos |
| Equipo que no está en la faena | «Se leyó «KPL-133», pero no calza» y el equipo no se propone |
| Móvil 390 px | Sin desborde horizontal |
| Consola y red | Sin errores de consola ni respuestas ≥ 400 |

En el caso de KPL-133, el equipo estaba en otra faena del fixture. La faena sólo cambia por
traslado, así que no se movió.

### Hallazgo: CPU compartida

En la primera pasada, `next dev` compilaba en la misma máquina, había carga de otra sesión y
llama.cpp corría con 4 hilos en 4 núcleos. Una página tardó 161 s (0,7 tokens/s) y la primera
pasó el tope de 180 s. El sistema se recuperó como estaba previsto: la página fallida se volvió a
tomar a los 5 minutos y se leyó.

Mientras tanto, la revisión abierta dejó de esperar a los 5 minutos y mostró «La lectura de la
letra está tardando: completa el encabezado mirando la foto.». Ese aviso se agregó antes de esta
pasada, al revisar el caso del lector caído. Sin él, el texto seguía prometiendo «unos segundos».

La guía de encendido recomienda medir en producción y probar menos hilos si la app comparte
núcleos.

## Encendido automático en el deploy (segunda pasada, mismo día)

A pedido del usuario, encenderlo ya no tiene pasos a mano:

- `deploy:prod` tiene un paso nuevo al final, `deploy_paper_reader`, que va
  después de desarmar el rollback y del respaldo programado. El paso:
  - respeta `PAPER_READER_URL=off` (o una URL de otro lector);
  - exige 4,5 GB de memoria disponible si el lector no corre;
  - instala el modelo, levanta el servicio sin forzar la recreación y espera a
    que la app lo vea.
  Si algo falla termina con un AVISO, sin revertir ni poner la release en rojo.
- `deploy:dev` no lo levanta por defecto (`DEV_PAPER_READER=1` sí), porque
  comparte la máquina con producción.
- La app apunta por defecto al servicio local. Si no responde, se comporta como
  apagada: no marca «Leyendo la letra» y vuelve a disparar la lectura al abrir
  la cola o una revisión.
- El estado de la respuesta se recuerda 30 s y la pregunta tiene un tope de
  1,5 s.
- El apagado explícito es `off`, porque el respaldo no guarda variables vacías.
- La imagen de llama.cpp quedó fijada por digest: el índice multiarquitectura
  medido, con sha256 `a43fd2e2…` verificado contra el índice guardado.
- El instalador anota la verificación en `<archivo>.sha256`. Probado con los
  GGUF reales: la primera corrida tardó 9,2 s y la segunda 0,08 s.

Verificación de esta pasada:

- Vitest:
  - `deploy-workflow`, 8 casos nuevos. Corren la función real del deploy con el
    servidor simulado: camino feliz, URL explícita, dev/`off`/otro lector, sin
    memoria, ya corriendo, instalación fallida y lector mudo, además de la
    posición en el script y del compose. Al invertir el chequeo de memoria a
    propósito, 2 de ellos fallan.
  - Cliente (`off` y tope propio de `/health`), reglas y pantalla: 151 en verde
    en total.
- PGlite 20/20. El lector caído ahora se ve como apagado, se vuelve a disparar
  y, cuando vuelve, la página aparece esperando lectura.
- `docker compose config` con los perfiles `lector` y `backup` resuelve sin
  errores.
- El deploy real no se corrió: lo corre el usuario.

## No verificado

- **El paso del deploy no se ejecutó contra el servidor real**, sólo con el servidor simulado. Se
  verá en el próximo `deploy:prod`: el primero tarda unos minutos más por la descarga.
- **La imagen Docker de llama.cpp (`ghcr.io/ggml-org/llama.cpp:server-b13151`) no se bajó ni se
  probó.** El modo automático negó el `docker pull`. La verificación usó el mismo `llama-server`
  como binario local, con los mismos GGUF y las mismas banderas. Antes de encenderlo en
  producción hay que levantar el perfil `lector` y mirar `/health`.
- El tiempo por página en el servidor de producción (x86) no se midió.
- El instalador del modelo no se corrió dentro del contenedor. Los sha256 y tamaños son los de
  los archivos ya descargados y verificados.
