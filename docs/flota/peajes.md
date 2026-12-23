# Peajes por faena

La ruta `/flota/peajes` presenta una estimación operacional. Los cobros que se leen en los portales de las concesionarias se conservan aparte. La diferencia corresponde a cobro menos estimación y solo suma pares con ambos montos. Una celda vacía indica falta de datos. El período corresponde al día del tránsito en Chile.

## Activación

1. Aplicar la cadena habitual de migraciones hasta `0438_fleet_toll_queries` y el bootstrap RBAC. Comprobar el interruptor de Peajes en Flota. Los dos permisos iniciales son del administrador. Delegar lectura con `flota:view_tolls`. La configuración exige además `flota:manage_tolls` y acceso global. Excel requiere `flota:export`. Historial y conductor respetan los permisos GPS de Flota.
2. En Configuración registrar por patente la categoría, modalidad y fecha inicial. La clasificación incluye ejes, doble rueda y remolque cuando corresponde. Una modificación con la misma fecha sustituye la clasificación anterior desde ese día y conserva el registro previo. Un equipo sin perfil genera pasadas sin costo estimado. Evitar inferir los ejes a partir de la marca. **Perfiles según los cobros recibidos** propone los equipos sin perfil que las concesionarias cobraron al menos cinco veces y en la misma categoría en 9 de cada 10 cobros de los últimos 12 meses. Se registran juntos, con TAG y desde el primer cobro. Los demás se listan para definirlos a mano.
3. Comprobar la tarea `fleet-tolls` del cron y su última ejecución. Procesa el historial disponible de hasta 30 días la primera vez y al publicar un catálogo. Después revisa dos horas cada 15 minutos y amplía a 72 horas durante la madrugada. La próxima corrida recupera interrupciones desde su última marca, dentro del período disponible. El historial detallado sigue la purga de GPS y el resumen de cruces se purga a los 24 meses durante la sincronización.
4. En Configuración, **Acceso a los portales**, guardar el usuario y la clave de cada concesionaria. Quedan cifrados con el llavero de la aplicación (`DTE_SETTINGS_KEYRING`) y no se vuelven a mostrar. Puente Industrial envía un código por correo en cada ingreso: para esa cuenta hay que guardar además el buzón IMAP que lo recibe.
5. Encender **Consultar los portales cada mes**, o pedir meses sueltos desde **Cobros recibidos**.
6. Para desactivar el flujo, apagar Peajes. El interruptor corta también la sincronización, por lo que hay que mantener la purga de resúmenes si se deshabilita por períodos largos.

## Consulta a los portales

La plataforma entra a cada portal, descarga el detalle y lo guarda. No depende de ningún programa externo.

- **Cola.** Cada pedido es una cuenta y un mes en `fleet_toll_queries`. El botón de **Cobros recibidos** agrega pedidos. Con la consulta mensual encendida, el cron `fleet-tolls` agrega el mes anterior desde el día 2, una vez al día y después de las 7:00, hasta que la cuenta queda aceptada. Tras tres fallas seguidas de una cuenta deja de pedirla hasta que alguien guarde de nuevo su clave o una consulta a mano termine bien.
- **Servicio.** `peajes` (`docker-compose.yml`) atiende la cola de a una consulta. Corre `scripts/peajes-worker.ts` en una imagen propia, la etapa `peajes` del `Dockerfile`, con Chrome, Firefox y Python. Si se apaga a mitad de una consulta, la devuelve a la cola. Si no da señales en unos minutos, la pantalla lo avisa.
- **CAPTCHA.** Los resuelve el mismo servicio: el audio con faster-whisper y el tablero de imágenes con un clasificador ONNX. Ni el audio ni las imágenes salen del servidor. Costanera Norte y Vespucio Sur usan Camoufox porque tienen Turnstile. Los demás portales usan Chrome con Patchright.
- **Resultado.** Una consulta queda aceptada si cuadra con los totales del portal y se hizo después del fin del mes. Con cualquier aviso queda parcial y no reemplaza a una aceptada. Cuando un portal dice que no hay movimientos sin indicar el período, se contrasta con las facturas de compra del portal DTE. **Consultas por revisar** muestra fallas, avisos y los cobros repetidos que se pueden reclamar.
- **Datos del servicio.** El volumen `bodega-peajes` guarda las sesiones de los portales, los modelos y la evidencia de cada consulta (`consultas/<id>`, captura y HTML de la falla, 60 días). No entra en los respaldos: todo se puede volver a crear.

### Desplegar el servicio

`npm run deploy:prod` arma la imagen y levanta el servicio al final, sin revertir la release si falla. La primera vez instala los navegadores (varios minutos) y al arrancar baja ≈1,7 GB de modelos. Pide 4 GB de memoria disponible. `PEAJES_DEPLOY=0` lo omite. `deploy:dev` no lo levanta, salvo con `DEV_PEAJES=1`: usaría las mismas cuentas que producción.

En el servidor:

```bash
docker compose --profile peajes ps
docker compose --profile peajes logs --tail=100 peajes
docker compose --profile peajes restart peajes
```

Las versiones de los navegadores están en `services/peajes/package.json` y deben coincidir con las de la raíz (lo vigila `lib/__tests__/peajes-service.test.ts`). Las de Python, en `services/peajes/requirements.txt`.

### Probarlo en desarrollo

```bash
npx patchright install chromium && npx camoufox fetch
PEAJES_CANAL_CHROME=chromium npx tsx --env-file=.env.local scripts/peajes-worker.ts
```

Para los CAPTCHA hacen falta `ffmpeg` y un Python con `services/peajes/requirements.txt`, indicado en `CAPTCHA_PYTHON`. Las pruebas de los portales que abren un navegador se omiten si no está instalado el de Patchright. Las que necesitan ventana corren con `PEAJES_PRUEBA_VENTANA=1`.

### Meses leídos antes

**Archivos de cobros anteriores**, en Configuración, recibe uno o varios JSON v2 preliminares que sumen hasta 20 MB. Repetir la carga no duplica cobros. Lo que entregue un portal siempre pesa más que estos archivos.

## Qué cobros se usan

**Cobros recibidos** muestra, por concesionaria y mes, el monto recibido y lo que falta. Por mes y cuenta vale la última cobertura completa o el último cero confirmado. Si no existen, vale la última parcial con filas. Las consultas fallidas y parciales vacías no desplazan los cobros disponibles. Una consulta aceptada hecha después del fin de mes pesa más que cualquier archivo cargado a mano. La pantalla y el Excel conservan el estado del lote y la categoría cobrada. No se almacena la fila bruta del portal.

Un mes aparece como **Cerrado** cuando las diez cuentas tienen una consulta aceptada posterior al fin del mes. La faena sale de la estadía del equipo ese día, así que corregir un traslado o un uso personal cambia el informe sin volver a consultar. Una patente cobrada que no existe en la flota aparece como «Sin asignar»: hay que registrar el equipo o reclamar el cobro a la concesionaria.

Survías (Talca–Chillán) se recibe y se imputa a faena, pero no se estima por GPS: sus plazas todavía no están en el catálogo de puntos.

## Revisión de puntos y tarifas

El catálogo de Configuración es JSON completo. Copiar la versión vigente, editarla y publicar manteniendo los identificadores y cuentas anteriores. Conservar los intervalos históricos. El informe vuelve a resolver precios y estadías al consultar, incluso después de correcciones. Las revisiones de catálogo y perfiles son registros separados con autor y fecha. Las correspondencias se derivan al consultar.

- Los puntos geográficos provienen de [Infraestructura DGC](https://rest-sit.mop.gob.cl/arcgis/rest/services/CCOP/INFRA_DGC/MapServer/3) y de la [capa histórica de 2017](https://rest-sit.mop.gob.cl/arcgis/rest/services/CCOP/PuntosPeajes/MapServer/0). Se descartaron los precios de la capa antigua. Las ubicaciones de [Coihue](https://mapcarta.com/es/N12159040363) y [Renaico](https://mapcarta.com/es/N12152931945) se contrastaron con recorridos y tránsitos. Datos de [OpenStreetMap y colaboradores](https://www.openstreetmap.org/copyright) vía Mapcarta.
- Las coordenadas usan grados decimales. `heading` es el rumbo de avance en grados desde el norte y `width` el ancho total transversal en metros. `direction` admite ambos sentidos con `*`, solo avance con `+` o solo regreso con `-`. `forward` y `reverse` deben coincidir con los nombres de sentido del portal. `aliases` contiene otros nombres de la plaza. La tolerancia normal es 300 segundos. Puentes Negros usa 420 segundos por el desfase observado.
- `reviewed` nulo excluye el punto. Para habilitarlo, verificar carretera, coordenadas, calzada, sentido, posibles duplicados entre plaza y pórtico, condiciones de cobro, tarifa y fecha de revisión. Mantener pendientes los tramos de cobro combinado mientras no se implementen sus reglas específicas.
- [Tarifarios del MOP](https://concesiones.mop.gob.cl/peajes-y-porticos/). Cada regla tiene origen, vigencia inclusiva, modalidad, sentido, días y franja en minutos desde medianoche con término exclusivo. Domingo es 0, sábado 6 y festivo 7. Dividir las franjas que pasan por medianoche. El orden de `amounts` figura en Configuración. Usar valores decimales en pesos, `null` para categorías sin respaldo y 0 solo para una exención explícita. Revisar los feriados y agregar el año a `calendarYears` antes de activar tarifas horarias de un nuevo año.
- El control semanal compara los diez documentos base de 2026 con el índice y sus huellas. Revisar manualmente cualquier alerta y renovar las referencias de seguimiento al cambiar de año. Una alerta no activa nuevos precios. Las fechas del catálogo inicial vencen el 31 de diciembre de 2026.
- Repetir la validación con una muestra independiente de al menos 100 tránsitos comparables del piloto. Medir detección, precisión y error monetario por proveedor. Objetivos del plan de 95 %, 98 % y máximo 3 % respectivamente. No usar la muestra de ajuste como certificación.
