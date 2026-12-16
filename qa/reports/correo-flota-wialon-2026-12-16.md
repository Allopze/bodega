# Rutas de OnWay y Wialon en el correo de flota

La [vista previa local](../evidence/flota-2026-12-16-previa/vista-previa.html) usa una lectura de producción del 15 de diciembre a las 22:45 de Chile. Simula la ejecución del 16 a las 07:00. Las consultas del informe se ejecutaron en una transacción de solo lectura con aislamiento repetible y reversión confirmada. No se invocó la ruta de envío ni se desplegaron cambios.

## Cobertura y presentación

El informe reúne por vehículo los dos proveedores y conserva la cobertura exclusiva de OnWay para velocidad. La sección de rutas compara los equipos evaluados con los que tienen GPS. Los motivos de exclusión se resumen por cantidad. El detalle de las pérdidas de señal incluye la última comunicación. Se mantienen los mapas y horarios de desvíos y el límite de 50 episodios de velocidad. Cuando hay litros diarios y motor encendido sin desglose horario se conserva el consumo y se indica qué mediciones faltan.

La sincronización completa de Wialon guardará una muestra por unidad e instante GPS, respetando la estadía del equipo. Se descartan muestras sin hora GPS, futuras o fuera de la ventana de conservación de 30 días. El refresco interactivo no genera muestras. La migración 0430 amplía los proveedores válidos. No se recuperan recorridos pasados. Se requieren cinco días de historial en la faena, además de posiciones del día analizado. La frecuencia de muestreo depende de la sincronización y puede omitir movimientos entre lecturas.

## Verificación

- Pasaron 164 pruebas rápidas y 26 pruebas de integración con PGlite, incluida la migración local. Se comprobó un desvío de Wialon, un equipo con ambos proveedores, la ausencia de puntos del día y la repetición de una muestra.
- Se verificó la cadena de 431 migraciones y una segunda generación sin diferencias. La actualización del manifiesto registró también los seis archivos anteriores que no tenían checksum.
- Chrome y WebKit abrieron el HTML del correo y la vista anotada a 320, 390, 800, 1.024 y 1.440 px. Las 20 combinaciones conservaron el ancho, el logo y el contenido. Se probaron los cuatro enlaces de navegación de la vista previa. Sin errores de página ni solicitudes externas.
- Queda pendiente la recepción en clientes reales de correo y comprobar la captura de los puntos de Wialon tras desplegar. Los datos son preliminares hasta el cierre de la jornada y la sincronización diaria de VisionLink.
