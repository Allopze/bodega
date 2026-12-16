# Ficha de vehículo · 16 de diciembre de 2026

Recorrido local de la aplicación en Chromium con PostgreSQL aislado, datos de prueba y dos perfiles. Se reprodujo el caso de GR-04 con propietario CHOME y ubicación pendiente en Panguipulli. La prueba de guardado usó otro vehículo de prueba.

## Hallazgos y comprobaciones

| Prioridad | Hallazgo | Resultado |
| --- | --- | --- |
| Alta | El aviso de ubicación no indicaba qué faena verificar. | La ficha nombra la faena registrada y ofrece confirmación a quien puede editar el vehículo. Se comprobó cancelar, confirmar y recargar en móvil. La operación conserva propietario y faena. PGlite cubre el rechazo si el equipo cambió de faena. |
| Alta | La navegación podía dejar la sección solicitada fuera de pantalla mientras se cargaba la pestaña. | Los enlaces a documentos, historial y combustible llevan el foco a la sección visible. Al volver a Resumen se conserva el período elegido. |
| Media | Estado repetido, acciones alejadas de sus datos y poca orientación cuando faltaba información. | Estado, faena y propietario se leen juntos. Las cuatro áreas del resumen ofrecen acciones según los datos y permisos. Se abrió y canceló el editor del plan, se comprobó el campo de lectura inicial y se abrió la actualización de vencimientos. |
| Media | La marca de la barra superior se cortaba a 320 px. | La barra compartida admite varias líneas. En los seis tamaños probados se midieron 0 px de desborde horizontal en el contenido y su contenedor. Las pestañas admiten desplazamiento propio en pantallas estrechas. |

El perfil de consulta ve la advertencia y los enlaces de lectura. No se ofreció el botón de confirmación ni el editor del plan, incluso al entrar directamente en `/flota/[id]/mantencion?editar=plan`.

## Evidencia local

- [Antes](../evidence/ficha-vehiculo-2026-12-16/antes.png) · [Escritorio con menú](../evidence/ficha-vehiculo-2026-12-16/escritorio.png) · [Menú plegado](../evidence/ficha-vehiculo-2026-12-16/sin-panel.png).
- [1024 px](../evidence/ficha-vehiculo-2026-12-16/ancho-1024.png) · [768 px](../evidence/ficha-vehiculo-2026-12-16/ancho-768.png) · [390 px](../evidence/ficha-vehiculo-2026-12-16/movil.png) · [Resumen móvil completo](../evidence/ficha-vehiculo-2026-12-16/movil-completo.png) · [320 px](../evidence/ficha-vehiculo-2026-12-16/ancho-320.png).
- [Confirmación](../evidence/ficha-vehiculo-2026-12-16/confirmacion.png) · [Perfil de consulta](../evidence/ficha-vehiculo-2026-12-16/consulta.png) · [Mediciones](../evidence/ficha-vehiculo-2026-12-16/verificacion.json).

Las capturas y mediciones están en el directorio local de evidencias, excluido de Git. Se ocultó el indicador de desarrollo de Next.js para las capturas finales.

## Pruebas y alcance

- Pasaron `npm run typecheck` y `npm run db:verify-migrations` (432 migraciones). No hubo cambios de esquema.
- ESLint pasó en los archivos modificados. El análisis global arrojó 17 advertencias previas en scripts de `qa/reports/uiux-2026-12-03/`, sin errores.
- Pasaron 389 pruebas rápidas en 40 archivos de Flota, ficha, mantención y cabeceras, y 38 pruebas con PGlite de catálogo de propietarios y maestros de Trinorma.
- Playwright completó 20 de 20 casos en Chromium de `ficha-vehiculo.spec.ts`, `flota.spec.ts` y `flota-documentos.spec.ts`. Incluyen baja y reactivación, permisos, navegación y actualización de vencimientos.
- Las cuatro rutas de la ficha pasaron la auditoría automática con axe de `accessibility.spec.ts`. En GR-04 con el aviso pendiente, axe tampoco detectó infracciones a 1456 y 390 px.
- El recorrido asistido de GR-04 en ambos perfiles terminó sin errores de consola ni respuestas HTTP de error. Una prueba móvil recargó la página antes de que terminara el guardado. La traza mostró que el diálogo ocultaba el botón al lector de pantalla. La prueba ahora espera que el diálogo se cierre antes de recargar.
- En la corrida final de Flota, el servidor de desarrollo registró una conexión interrumpida (`ECONNRESET`) al salir de Monitoreo GPS durante el refresco. El endpoint devolvió 200. No se reprodujo en el recorrido de GR-04.

La verificación se limitó a las rutas y pruebas indicadas. Queda fuera la validación en dispositivos físicos, otros motores de navegador y producción. Para ampliar cobertura, conviene repetir el flujo en Safari móvil con las pestañas desplazadas y tamaño de texto aumentado.
