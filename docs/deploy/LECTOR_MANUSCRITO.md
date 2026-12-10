# Lector de letra manuscrita (Reportes de turno)

Cuando un supervisor sube las fotos de los Reportes de Equipos en
**Mantención › Reportes de turno**, la app lee en segundo plano el encabezado
escrito a mano de cada página (fecha, código del equipo, turno, horómetro de
inicio y de término) y lo deja propuesto en la pantalla de revisión. La persona
confirma o corrige mirando la foto; nada se registra sin su confirmación.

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

En **Mantención › Reportes de turno › Lector de letra** (botón visible sólo con
`admin:config`, que también exigen las acciones) se elige:

- **Quién lee**: el modelo local (el de siempre), la **API de Anthropic** o
  **Command Code** (su Provider API, `https://api.commandcode.ai/provider`).
- **Modelo**: Claude Opus 5.5 / Sonnet 5.5 / Haiku 5.5 / Fable 5.2 con
  Anthropic. Con Command Code, una lista de modelos con imágenes más el
  catálogo vivo de la cuenta (`/v1/models`), con búsqueda. Los modelos Claude
  (y los que el catálogo marque así) van por `/messages` con el SDK de
  Anthropic; el resto por `/chat/completions`.
- **Razonamiento**: el del modelo, o bajo/medio/alto/muy alto/máximo
  (`output_config.effort` en Anthropic; `reasoning_effort` en
  `/chat/completions`).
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

**Qué sale del servidor** con un lector externo: sólo el mosaico del
encabezado (los cinco renglones recortados), nunca la página completa. Cada
página se cobra a la cuenta del proveedor.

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
pero falla con una página, esa página tiene 3 intentos. Si fallan los 3, la
revisión dice «No se pudo leer la letra» y el encabezado se teclea. Si una
lectura tarda más de 5 minutos, la revisión deja de esperar y pide completar el
encabezado mirando la foto.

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
| `PAPER_READER_EFFORT` | `app` | (vacío = el del modelo) | `low`, `medium`, `high`, `xhigh` o `max`. |
| `PAPER_READER_ANTHROPIC_API_KEY` | `app` | — | Llave de la API de Anthropic. |
| `PAPER_READER_COMMANDCODE_API_KEY` | `app` | — | Llave de Command Code. |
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
- `lib/services/prevention-inspections/paper-header-reads.ts`: la cola en
  segundo plano. Guarda el resultado en `extraction.header` de cada página, sin
  migración.
