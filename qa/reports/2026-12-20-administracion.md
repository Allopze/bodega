# Simplificación de Administración · 20 de diciembre de 2026

El índice y el menú muestran seis áreas y 29 entradas principales con todos los permisos. Las 42 rutas principales originales siguen disponibles. Los seis subcatálogos de flota se despliegan desde su categoría. La búsqueda recorre los nombres individuales y los grupos autorizados. Los cuatro accesos rápidos se eligieron como atajos fijos y se filtran por permiso. No se midió frecuencia de uso.

## Distribución y navegación

| Grupo | Destinos |
| --- | --- |
| Parámetros de negocio | Operación, Días de aviso, Prevención, TI y Analítica |
| Usuarios y accesos | Usuarios, Suplencias y Roles |
| Correo y notificaciones | Correo, Plantillas de correo y Notificaciones |
| Integraciones externas | DTE, Talana y Lector de letra |
| Almacenamiento y respaldos | Almacenamiento de documentos y Respaldos |
| Seguridad y auditoría | Seguridad y bloqueos y Log de auditoría |

Bodega y Mantención comparten la pestaña Operación. Incluye retroactividad de entregas, umbral de próxima mantención, exención de cotizaciones de repuestos y diferencia admitida en compras. Se trasladaron estos últimos dos campos desde Parámetros operativos. El guardado de Operación es transaccional. Las demás pestañas conservan su ruta, lectura, autorización y guardado propios.

## Las 13 correcciones de Impeccable

| Hallazgo | Resultado |
| --- | --- |
| F1 | Operación compara la versión inicial con los valores vigentes bajo un bloqueo de transacción. Solo guarda campos modificados. Un conflicto bloquea el envío completo hasta que la persona acepte el valor actual o confirme el reemplazo. |
| F2 | El pie explica que las reglas afectan a todas las faenas e indica qué operaciones usarán los valores nuevos. |
| F3 y F5 | El formulario avisa al seguir enlaces internos, cambiar de pestaña, recargar o cerrar. La pestaña activa conserva la edición en ambas rutas históricas. |
| F4 | La búsqueda prioriza nombres exactos y palabras completas. TI devuelve su pestaña y Tipos de activo TI. Retroactividad, umbral, tolerancia y plazos llevan a las reglas correspondientes. |
| F6 y F7 | Los enlaces y el despliegue de subcatálogos del índice tienen al menos 44 px de alto en móvil. Las pestañas también tienen un mínimo de 44 px de ancho. |
| F8 y F9 | Ajustes técnicos mantiene la URL y se encuentra por el nombre anterior. El índice identifica Bodega y Mantención. Catálogos distingue Compras, Inventario y equipos y Prevención sin añadir acordeones. |
| F10 y F11 | Las excepciones se registran internamente. El formulario conserva los valores, ofrece instrucciones de recuperación y enfoca el primer campo inválido. |
| F12 y F13 | Las ayudas de Operación usan interlineado de 1,4 en móvil. A 390 y 320 px los atajos se distribuyen en dos pares y las pestañas en filas de tres y dos. |

## Verificación

- Typecheck, lint de los archivos modificados y comprobación de espacios de Git sin errores.
- 1.777 pruebas rápidas aprobadas en 158 archivos. Se repitieron las 11 pruebas de acciones de parámetros tras añadir el caso de referencia inicial ausente o inválida.
- 32 pruebas con PGlite aprobadas. Con dos formularios abiertos en 7 días, guardar 8 días y después una tolerancia distinta mantiene los 8 días. También se verificaron el conflicto en el mismo campo, una confirmación obsoleta, la confirmación vigente, la auditoría y la reversión sin filtrar el error de base de datos.
- Chromium con Playwright a 1.608, 390 y 320 px. Se comprobaron las seis áreas, las 29 entradas, el acordeón, los permisos parciales, la búsqueda, las dimensiones táctiles, los avisos de salida, la conservación del borrador y el foco ante un conflicto simulado. Sin desborde horizontal ni errores de consola en el recorrido final. Impeccable capturó Operación a 1.440 y 390 px.
- Sin cambios de esquema, permisos ni datos de producción.

## Límites de cobertura

La base local de desarrollo no aceptó conexiones en el puerto 5433. Se usaron componentes reales aislados, estilos y fuente del proyecto, sesión y datos sintéticos, con enrutador y acciones de navegador simulados. Queda pendiente ejecutar e2e/admin-index.spec.ts con sesión autenticada. La protección de salida cubre enlaces internos y descargas de la página mediante beforeunload. No se comprobó Atrás o Adelante dentro de la aplicación sin recarga ni el cierre forzado del navegador.

[Galería local con las cinco imágenes incrustadas](2026-12-20-administracion/capturas.html). Git excluye estas evidencias locales.

## Capturas con datos de prueba

### Panel de Administración

![Panel de Administración en escritorio](2026-12-20-administracion/index1608.png)

![Panel de Administración en móvil](2026-12-20-administracion/index390.png)

### Parámetros de negocio · Operación

![Parámetros de negocio · Operación en escritorio](2026-12-20-administracion/operation1608.png)

![Parámetros de negocio · Operación en móvil](2026-12-20-administracion/operation390.png)

![Conflicto de edición en móvil](2026-12-20-administracion/conflicto390.png)
