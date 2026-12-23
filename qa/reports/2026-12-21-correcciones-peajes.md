# Correcciones de peajes · 21 de diciembre de 2026

## Resultado

Las pruebas locales cubren los doce hallazgos de [la auditoría del extractor](../../../peajes-scrapper/docs/auditoria-peajes-2026-12-21.md). La entrega definitiva de noviembre sigue pendiente de cobertura de las nueve cuentas y de respaldo de las estadías. Las pruebas de integración usaron cuentas y vehículos ficticios. No se modificaron los datos operacionales.

| Hallazgos | Cambio | Comprobación |
| --- | --- | --- |
| 1 y 2 | Se conserva el día chileno de la consulta. Valles registra el intervalo de cada factura y la cartola global no acredita el resto. | La rectificación del 1 de noviembre de una consulta del 11 de octubre sigue preliminar. Una factura del 1 al 3 con pendientes de otro mes no certifica octubre. |
| 3 | Un cero ambiguo conserva el acumulado. El PDF de una consulta por patente debe identificar la patente y las dos fechas. | Dos filas quedaron intactas tras una respuesta JSON vacía y se retiraron solo con un cero explícito. La prueba del PDF cubrió patente y fecha incorrectas. |
| 4 | El paginador se busca en controles de paginación. Se revisan los filtros al recorrer la tabla. | En Chromium el selector numérico siguió en el contrato 101 y el costo fue $1.200. |
| 5 | Las versiones incompatibles se conservan para revisión y bloquean el cierre. | En ambos órdenes se conservaron $1.200 y $3.100, con aviso de conflicto. Se probaron abonos y multiplicidad sin hora. |
| 6 | El cierre identifica al predecesor definitivo. El acuse por destino se guarda en SQLite. | Una prueba temporal envió a la función receptora los bytes originales de A y C generados por el extractor, con B preliminar intermedia. Se aceptaron ambos y el segundo envío de C fue reconocido como duplicado. La prueba HTTPS usa un servidor local. |
| 7 | El extractor rechaza una carga fuera del mes. Chome conserva la mejor cobertura por cuenta y mes. | Una parcial manual de menor monto y otra vacía no desplazaron la completa. Un cero confirmado sí lo hizo. |
| 8 | La faena del día se obtiene de las estadías visibles en Chome. El Excel incorpora Asignaciones de peajes. Un activo sin respaldo queda sin asignar en el extractor. | Se leyó el Excel descargado en Chromium con el lector del extractor. Una pasada sintética por $3.900 quedó imputada a Cabrero con respaldo. Se probaron huecos, traslados y solapamientos. |
| 9 y 10 | Se validan fecha civil, hora separada, monto y presencia de plaza. Se distingue medianoche de hora ausente. | Se rechazaron la hora 25:80 y montos con separadores irregulares. Se conservó medianoche en pantalla y en Excel. |
| 11 y 12 | El Excel mensual identifica el intento parcial y muestra segundos. El acumulado usa las equivalencias de faenas y una matriz mensual. | Se reabrieron los libros. La primera extracción fallida identifica su propio folio. La exportación de dos meses mostró las nueve cuentas y normalizó STA FE como SANTA FE. |

## Archivos de noviembre

Se reprocesaron sin conexión los archivos locales de Valles y Nahuelbuta. Al comparar patente original, instante, plaza, sentido y monto con el detalle guardado se obtuvieron 446 filas por $5.643.250 y 128 por $584.150 respectivamente, sin diferencias ni errores de lectura. No se volvió a certificar la cobertura. La migración SQLite en una copia mantuvo 1.955 tránsitos, 26 intentos y 10 revisiones. El trabajo no reescribió lotes históricos.

## Verificaciones

- Extractor en copia aislada con Node 24.22.2. Typecheck y 117 pruebas en 13 archivos. Se usó el Chromium local 1255 porque faltaba la compilación 1248. No hay script de lint en ese proyecto.
- Chome. Typecheck, lint de los archivos del módulo, ocho pruebas rápidas y cuatro pruebas PGlite del módulo. Se ejecutó además la prueba temporal de intercambio entre proyectos. La cadena de 436 migraciones incluye 0435. La segunda generación no detectó cambios. Se validaron los cambios con git diff --check en ambos proyectos.
- PostgreSQL desechable y servidor Next.js local. Inicio de sesión de administrador, carga preliminar en Configuración, vista Conciliación y descarga del libro de nueve hojas. En escritorio y a 390 px se mostró 00:00:00. A 390 px el ancho del documento fue de 390 px. La primera automatización envió el formulario de acceso antes de la hidratación. Se repitió después de que la página estuviera lista con credenciales ficticias. El recorrido final no registró errores de página ni respuestas HTTP de error.
- No se ejecutaron las suites completas de Chome, otros motores ni dispositivos físicos. No hubo acceso en vivo a las concesionarias, al equipo dedicado ni al receptor de producción.

## Puesta en servicio

Aplicar la migración 0435 y actualizar Chome antes del extractor. Volver a consultar después del cierre las cuentas que carecen de evidencia de fecha o cobertura. Usar el Excel de Chome para rectificar las faenas y revisar cualquier discrepancia antes de cerrar. En particular, el cruce histórico de KCH-129 y KCH-131 sigue pendiente de reconfirmación. Entregar los definitivos en orden al mismo destino. Para la operación detallada ver [peajes por faena](../../docs/flota/peajes.md).

## Fallas del CI corregidas · 22 de diciembre de 2026

- **El cálculo no se habría ejecutado nunca en producción.** La línea de `fleet-tolls` en el crontab de `docker-compose.yml` tenía cuatro campos de horario en vez de cinco, y `crond` descarta una línea así sin detener el arranque. Ahora corre cada 15 minutos, y una prueba exige los cinco campos en todas las líneas.
- `PEAJES_TOKEN` entra en el respaldo de configuración: lista del script, botón «Respaldar ahora» y servicio `backup-scheduler`.
- Los tres desplegables de Peajes miden al menos 44 px de alto en el teléfono. Medido a 390 y 1366 px con un cruce sembrado, sin desborde ni errores de consola.
- `ARCHITECTURE.md` cuenta los dos permisos nuevos (320 en total, 15 de Flota).
- La prueba del menú de Control operacional incluye Peajes.

En navegador pasaron 46 de 46 pruebas de menú, flota y navegación por rol. El cron no se probó dentro de un contenedor: conviene revisar la primera ejecución de `fleet-tolls` después del despliegue.
