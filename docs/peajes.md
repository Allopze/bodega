# Peajes por faena

Peajes es un grupo propio de Control operacional, con cuatro pantallas:

| Pantalla | Ruta | Qué muestra |
|---|---|---|
| Panel | `/peajes` | Lo que costó el mes por faena, vehículo, plaza y día. Sale sólo de los cobros recibidos. |
| Conciliación | `/peajes/conciliacion` | La estimación por GPS frente a los cobros. La diferencia es cobro menos estimación y sólo suma pares con ambos montos. |
| Portales | `/peajes/portales` | Estado de cada concesionaria, cola, meses recibidos e historial. Desde aquí se piden y se detienen las consultas, y se cargan cobros anteriores. |
| Perfiles | `/peajes/perfiles` | Categoría y forma de pago con que se estima cada vehículo. |

La configuración está en **Administración › Portales de peajes** (`/admin/peajes`): claves de las concesionarias, salidas de respaldo, buzón de códigos, consulta mensual, y puntos de cobro y tarifas.

Una celda vacía indica falta de datos. El período corresponde al día del tránsito en Chile. Los enlaces antiguos a `/flota/peajes` y `/peajes/configuracion` redirigen.

## Permisos

| Permiso | Permite |
|---|---|
| `peajes:view` | Ver Panel, Conciliación y los meses recibidos, dentro de las faenas de la persona |
| `peajes:export` | Descargar el Excel del Panel y de la Conciliación |
| `peajes:manage` | Pedir y detener consultas, poner una concesionaria en pausa, ver el detalle con captura, cargar cobros y registrar perfiles. Exige además acceso a todas las faenas |
| `admin:toll_settings` | Administración › Portales de peajes. Quien sólo tiene `peajes:manage` puede probar el ingreso, pero no cambiar una clave |

Al inicio los tiene sólo el rol administrador. Los tres primeros se pueden delegar desde Roles; el último sólo lo concede un administrador.

## Activación

1. Aplicar las migraciones hasta `0439_fleet_toll_portals` y `db:sync-rbac`. Los permisos `flota:view_tolls` y `flota:manage_tolls` cambian de nombre a `peajes:view` y `peajes:manage` sin perder a quién se asignaron. Si Peajes estaba apagado dentro de Flota, el módulo nuevo parte apagado.
2. En **Administración › Portales de peajes**, guardar el usuario y la clave de cada concesionaria. Quedan cifrados con el llavero de la aplicación (`DTE_SETTINGS_KEYRING`) y no se vuelven a mostrar. **Probar el ingreso** entra al portal sin leer ningún mes.
3. Ahí mismo, guardar el buzón IMAP que recibe los códigos de Puente Industrial y encender la consulta mensual con su día y hora.
4. En **Peajes › Perfiles**, registrar la categoría, modalidad y fecha inicial de cada vehículo. Una modificación con la misma fecha sustituye la clasificación anterior desde ese día y conserva el registro previo. Un equipo sin perfil genera pasadas sin costo estimado. Evitar inferir los ejes a partir de la marca. **Según los cobros recibidos** propone los equipos sin perfil que las concesionarias cobraron al menos cinco veces y en la misma categoría en 9 de cada 10 cobros de los últimos 12 meses. Se registran juntos, con TAG y desde el primer cobro. Los demás se listan para definirlos a mano.
5. Comprobar la tarea `fleet-tolls` del cron y su última ejecución. Procesa el historial disponible de hasta 30 días la primera vez y al publicar un catálogo. Después revisa dos horas cada 15 minutos y amplía a 72 horas durante la madrugada. La próxima corrida recupera interrupciones desde su última marca, dentro del período disponible. El historial detallado sigue la purga de GPS y el resumen de cruces se purga a los 24 meses durante la sincronización.
6. Para desactivar el flujo, apagar el módulo Peajes. El interruptor corta también la sincronización, por lo que hay que mantener la purga de resúmenes si se deshabilita por períodos largos.

## Consulta a los portales

La plataforma entra a cada portal, descarga el detalle y lo guarda. No depende de ningún programa externo.

- **Cola.** Cada pedido es una cuenta y un mes en `fleet_toll_queries`; sin mes, sólo prueba el ingreso. **Consultar portales** pide lo que falta del año o las concesionarias y meses que se elijan. Lo pedido por una persona pasa antes que lo automático.
- **Consulta mensual.** Con el interruptor encendido, el cron `fleet-tolls` agrega el mes anterior una vez al día, desde el día y la hora elegidos (al inicio, día 2 a las 7:00), hasta que la cuenta queda aceptada. Tras tres fallas seguidas de una cuenta deja de pedirla hasta que alguien guarde de nuevo su clave o una consulta a mano termine bien. Una cuenta en pausa sale de lo automático y de lo que falta.
- **Detener.** Lo que espera se cancela en el acto. La consulta en curso se corta en unos diez segundos y no guarda cobros.
- **Avisos.** Si hay consultas esperando y el servicio no da señales, avisa a TI. Cuando termina una tanda, avisa a quienes administran Peajes los portales que rechazaron el acceso o que no se pudieron cerrar.
- **Servicio.** `peajes` (`docker-compose.yml`) atiende la cola de a una consulta. Corre `scripts/peajes-worker.ts` en una imagen propia, la etapa `peajes` del `Dockerfile`, con Chrome, Firefox y Python. Si se apaga a mitad de una consulta, la devuelve a la cola. La falta de señales se ve en Portales y en TI › Integraciones.
- **CAPTCHA.** Los resuelve el mismo servicio: el audio con faster-whisper y el tablero de imágenes con un clasificador ONNX. Ni el audio ni las imágenes salen del servidor. Costanera Norte y Vespucio Sur usan Camoufox porque tienen Turnstile. Los demás portales usan Chrome con Patchright.
- **Resultado.** Una consulta queda aceptada si cuadra con los totales del portal y se hizo después del fin del mes. Con cualquier aviso queda parcial y no reemplaza a una aceptada. Cuando un portal dice que no hay movimientos sin indicar el período, se contrasta con las facturas de compra del portal DTE. El detalle de cada consulta muestra los pasos, los avisos, los cobros repetidos que se pueden reclamar y, si falló, la pantalla donde se detuvo.
- **Datos del servicio.** El volumen `bodega-peajes` guarda las sesiones de los portales, los modelos y la evidencia de cada consulta (`consultas/<id>`, captura y HTML de la falla, 60 días). La captura que se ve en la plataforma vive en la base y se borra a los 30 días. El volumen no entra en los respaldos: todo se puede volver a crear.

### Salidas de respaldo

Algunos portales, sobre todo Costa Arauco, bloquean direcciones. Google también puede bloquear al servidor mientras se resuelve un CAPTCHA. En esos casos la consulta se repite por otra salida, configurada en **Administración › Portales de peajes › Salidas de respaldo**. Puede ser un equipo propio con SSH o un proxy HTTP con usuario y clave, como los de Webshare.

- **Cuándo cambia de salida.** Parte por el servidor. Si el portal no responde, rechaza la conexión (403, 429 o 451) o Google la bloquea antes de ingresar, sigue con las salidas en el orden de la lista. Una clave rechazada nunca se repite por otra salida, porque puede bloquear la cuenta. Si una concesionaria abrió por una salida, durante las 24 horas siguientes parte por ella.
- **Llave de los equipos.** La plataforma no usa llaves personales ni las del servidor. Crea una propia al agregar el primer equipo con SSH y guarda la parte privada cifrada. La pantalla muestra el comando que la autoriza en cada equipo. Sólo permite conexiones al puerto 443: no da consola, archivos ni otros puertos. Para cambiarla, quitar todos los equipos con SSH y volver a agregarlos. Al dejar un equipo, borrar además su línea `plataforma-peajes` de `~/.ssh/authorized_keys`.
- **Agregar un equipo.** Escribir nombre, servidor, usuario y puerto. Si el equipo no publica su puerto SSH y se llega con `cloudflared access ssh`, marcar **Se llega por un túnel de Cloudflare**; no sirve si esa aplicación pide iniciar sesión en Cloudflare Access. Después, ejecutar el comando en el equipo y usar **Probar**, que entra y abre el portal de Costa Arauco por ahí.
- **Agregar un proxy.** Elegir **Proxy** y escribir nombre, servidor, puerto, usuario y clave. En Webshare están en [Proxy List](https://dashboard.webshare.io/proxy/list), con la conexión **Direct**; el usuario y la clave son los mismos para toda la lista. Cada proxy es una salida. No sirve la conexión **Rotating**, porque cambia de dirección a mitad del ingreso. Conviene uno de Chile: el plan gratuito de Webshare no deja elegir país. La clave se guarda cifrada y se borra al quitar la salida. Al editar, dejarla vacía conserva la guardada.
- **Qué ve el dueño del proxy.** A qué portales se entra y cuánto tráfico pasa, pero no los datos: por la salida sólo pasan conexiones https. El navegador tampoco recibe la clave del proxy, porque el servicio se identifica por él.
- **Identidad del equipo.** La primera conexión la anota y las siguientes exigen la misma. Si se reinstala el equipo, editar la salida y guardarla.
- **Dónde se ve.** El detalle de cada consulta dice por dónde salió. El motivo completo de una falla queda en el registro del servicio.

El túnel se abre sólo mientras dura la consulta (`lib/fleet/tolls/exit-chain.ts`; `tunel.ts` y `proxy.ts` en `portales/navegador`). La imagen trae `ssh` y `cloudflared`, con la versión y la suma fijadas en el `Dockerfile`.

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

Para los CAPTCHA hacen falta `ffmpeg` y un Python con `services/peajes/requirements.txt`, indicado en `CAPTCHA_PYTHON`. Las pruebas de los portales que abren un navegador se omiten si no está instalado el de Patchright. Las que necesitan ventana corren con `PEAJES_PRUEBA_VENTANA=1`. La del túnel usa el `sshd` del equipo y se omite en CI. Para probar una salida por Cloudflare hace falta `cloudflared`.

### Meses leídos antes

**Cargar cobros anteriores**, en Portales, recibe uno o varios JSON v2 preliminares que sumen hasta 20 MB. Repetir la carga no duplica cobros. Lo que entregue un portal siempre pesa más que estos archivos.

## Qué cobros se usan

**Meses recibidos**, en Portales, muestra por concesionaria y mes el monto recibido y lo que falta. Por mes y cuenta vale la última cobertura completa o el último cero confirmado. Si no existen, vale la última parcial con filas. Las consultas fallidas y parciales vacías no desplazan los cobros disponibles. Una consulta aceptada hecha después del fin de mes pesa más que cualquier archivo cargado a mano. La pantalla y el Excel conservan el estado del lote y la categoría cobrada. No se almacena la fila bruta del portal.

El Panel advierte cuando falta alguna de las diez cuentas, cuando hay datos parciales y cuando un monto viene de un archivo. La faena sale de la estadía del equipo ese día, así que corregir un traslado o un uso personal cambia el informe sin volver a consultar. Una patente cobrada que no existe en la flota aparece como «Sin faena»: hay que registrar el equipo o reclamar el cobro a la concesionaria. Si la concesionaria leyó mal la patente de un vehículo propio, se agrega a `lib/fleet/tolls/misread-plates.ts`: el cobro pasa a ese vehículo y conserva la patente cobrada, que se ve en el detalle de Conciliación. Hoy están FZFS-28 (es FZFS-26) e IDSJ-73 (es TDSJ-73).

Survías (Talca–Chillán) se recibe y se imputa a faena, pero no se estima por GPS: sus plazas todavía no están en el catálogo de puntos.

## Tarifas al día

El cron `fleet-tolls` revisa una vez al día la [página de tarifarios del MOP](https://concesiones.mop.gob.cl/peajes-y-porticos/) (`lib/fleet/tolls/watch.ts`), lee los PDF nuevos o reemplazados (`lib/fleet/tolls/tariffs.ts`) y publica un catálogo con sus precios. **Revisar ahora**, en Administración › Portales de peajes, hace lo mismo en el acto.

- **Qué carga.** Valles del Biobío, Ruta Nahuelbuta, Costa Arauco, Puente Industrial (con TAG), Ruta del Maipo y Ruta Sur. Costanera Norte, Vespucio Sur y Vespucio Norte cobran por horario, con una tabla distinta cada año, y se cargan a mano. Ninguno de sus pórticos está habilitado para estimar.
- **Vigencia.** Un año sin tarifas parte el 1 de enero, aunque el documento aparezca días después: el informe se recalcula solo. Si el MOP reemplaza un documento del año en curso, los precios nuevos rigen desde el día en que se leen, porque el documento no dice desde cuándo. Los intervalos anteriores se conservan.
- **Qué no publica.** Un documento con una plaza, una fila o un título que no se reconoce. Tampoco uno donde un precio sube o baja más de 20 % (o de $100, en los más bajos), o donde una categoría empieza o deja de cobrar. En esos casos las tarifas quedan como estaban, avisa a quienes tienen `admin:toll_settings` y reintenta cada día.
- **Cómo se resuelve.** Cargando a mano las tarifas de esa concesionaria. Desde ahí el documento cuenta como leído. Lo que mande una persona se respeta hasta que el MOP publique otro documento.
- **Si el sitio falla.** Todo queda como estaba y avisa cuando lleva una semana con fallas.

Si el MOP cambia una tabla, se ajusta `LAYOUTS` en `tariffs.ts`. Las pruebas usan los textos reales de los PDF de 2025 y 2026 (`__fixtures__/mop-tariffs.json`).

## Revisión de puntos y tarifas

El catálogo de Administración › Portales de peajes es JSON completo. Copiar la versión vigente, editarla y publicar manteniendo los identificadores y cuentas anteriores. Conservar los intervalos históricos. El informe vuelve a resolver precios y estadías al consultar, incluso después de correcciones. Las revisiones de catálogo y perfiles son registros separados con autor y fecha. Las correspondencias se derivan al consultar.

- Los puntos geográficos provienen de [Infraestructura DGC](https://rest-sit.mop.gob.cl/arcgis/rest/services/CCOP/INFRA_DGC/MapServer/3) y de la [capa histórica de 2017](https://rest-sit.mop.gob.cl/arcgis/rest/services/CCOP/PuntosPeajes/MapServer/0). Se descartaron los precios de la capa antigua. Las ubicaciones de [Coihue](https://mapcarta.com/es/N12159040363) y [Renaico](https://mapcarta.com/es/N12152931945) se contrastaron con recorridos y tránsitos. Datos de [OpenStreetMap y colaboradores](https://www.openstreetmap.org/copyright) vía Mapcarta.
- Las coordenadas usan grados decimales. `heading` es el rumbo de avance en grados desde el norte y `width` el ancho total transversal en metros. `direction` admite ambos sentidos con `*`, solo avance con `+` o solo regreso con `-`. `forward` y `reverse` deben coincidir con los nombres de sentido del portal. `aliases` contiene otros nombres de la plaza. La tolerancia normal es 300 segundos. Puentes Negros usa 420 segundos por el desfase observado.
- `reviewed` nulo excluye el punto. Para habilitarlo, verificar carretera, coordenadas, calzada, sentido, posibles duplicados entre plaza y pórtico, condiciones de cobro, tarifa y fecha de revisión. Mantener pendientes los tramos de cobro combinado mientras no se implementen sus reglas específicas.
- [Tarifarios del MOP](https://concesiones.mop.gob.cl/peajes-y-porticos/). Cada regla tiene origen, vigencia inclusiva, modalidad, sentido, días y franja en minutos desde medianoche con término exclusivo. Domingo es 0, sábado 6 y festivo 7. Dividir las franjas que pasan por medianoche. El orden de `amounts` figura junto al catálogo vigente. Usar valores decimales en pesos, `null` para categorías sin respaldo y 0 solo para una exención explícita.
- Los feriados salen de `chileHolidays` (`lib/prevention/miper/business-days.ts`), que los calcula según la ley para cualquier año. En `holidays` del catálogo sólo van los que una ley dicte para un año en particular.
- Repetir la validación con una muestra independiente de al menos 100 tránsitos comparables del piloto. Medir detección, precisión y error monetario por proveedor. Objetivos del plan de 95 %, 98 % y máximo 3 % respectivamente. No usar la muestra de ajuste como certificación.
