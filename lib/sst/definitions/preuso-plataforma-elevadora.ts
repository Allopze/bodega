import type { ChecklistDefinition, ChecklistSection } from '../types'
import { PREUSO_OBSERVATIONS_SECTION, chequeo, datosEquipoSection, preusoDefinition } from './preuso-izaje-common'

/**
 * Chequeo preuso de plataforma elevadora de personas, tipo alzahombre (Tanda 3,
 * CTL-01 y CTL-03). Ítems vitales (daño fatal): barandas y portillo, controles de
 * emergencia y descenso de emergencia, limitador de carga, estabilizadores o ejes,
 * arnés y anclaje, frenos y distancia a líneas eléctricas.
 */
export const PREUSO_PLATAFORMA_ELEVADORA_SECTIONS: ChecklistSection[] = [
  datosEquipoSection(),
  {
    id: 'documentos_plataforma',
    title: '1. Documentos y certificación',
    description: 'La certificación del equipo y la autorización del operador son exigencia del mandante [MANDANTE] o buena práctica [BP].',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('certificacion_plataforma', 'Certificación de la plataforma vigente.', 'grave'),
      chequeo('manual_placa_capacidad', 'Placa de capacidad y manual del fabricante en el equipo y legibles.', 'grave'),
      chequeo('operador_autorizado', 'El operador está autorizado por la empresa para operar esta plataforma.', 'grave'),
    ],
  },
  {
    id: 'canastilla',
    title: '2. Canastilla y protección de las personas',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('barandas_portillo', 'Barandas completas y portillo de acceso con cierre automático.', 'fatal'),
      chequeo('arnes_anclaje', 'Arnés con cuerda de vida y punto de anclaje de la canastilla en buen estado.', 'fatal'),
      chequeo('limitador_carga', 'Limitador de carga o sensor de sobrecarga de la canastilla operativo.', 'fatal'),
      chequeo('piso_canastilla', 'Piso de la canastilla firme, antideslizante y sin materiales sueltos.', 'grave'),
    ],
  },
  {
    id: 'controles_emergencia',
    title: '3. Controles y emergencia',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('controles_emergencia', 'Botones de parada de emergencia, en canastilla y en la base, funcionando.', 'fatal'),
      chequeo('descenso_emergencia', 'Descenso de emergencia probado y accesible desde el suelo.', 'fatal'),
      chequeo('alarma_inclinacion', 'Alarma de inclinación y alarma de movimiento funcionando.', 'grave'),
      chequeo('controles_rotulados', 'Controles rotulados y con retorno a neutro.', 'grave'),
    ],
  },
  {
    id: 'estabilidad_plataforma',
    title: '4. Estabilidad y entorno',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('estabilizadores', 'Estabilizadores o ejes extendidos y bloqueados, sobre terreno firme y nivelado.', 'fatal'),
      chequeo('distancia_lineas_electricas', 'Distancia a líneas eléctricas respetada.', 'fatal'),
      chequeo('viento_limite', 'Viento bajo el límite que fija el fabricante.', 'grave'),
      chequeo('area_segregada', 'Área bajo la plataforma señalizada y sin personas.', 'grave'),
    ],
  },
  {
    id: 'mecanica_plataforma',
    title: '5. Frenos, hidráulico y estructura',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('frenos', 'Frenos de traslado y de estacionamiento funcionando.', 'fatal'),
      chequeo('sistema_hidraulico', 'Sistema hidráulico sin fugas en mangueras, cilindros ni conexiones.', 'grave'),
      chequeo('estructura_brazo', 'Brazo o tijera sin deformaciones, grietas ni soldaduras reparadas.', 'grave'),
      chequeo('neumaticos', 'Neumáticos con presión y desgaste adecuados, sin cortes.', 'grave'),
      chequeo('extintor', 'Extintor vigente, cargado y accesible.', 'moderado'),
    ],
  },
  PREUSO_OBSERVATIONS_SECTION,
]

export const PREUSO_PLATAFORMA_ELEVADORA: ChecklistDefinition = preusoDefinition({
  code: 'preuso_plataforma_elevadora',
  title: 'Chequeo preuso de plataforma elevadora',
  subtitle: 'Antes de operar: uno por equipo y por turno.',
  applicableTo: 'Supervisor o jefe de faena junto al operador, en la puerta del equipo, desde el teléfono. Aplicable a cada plataforma elevadora de personas (alzahombre) de la faena.',
  objective: 'Verificar antes de operar la canastilla, los controles de emergencia, la estabilidad y los frenos de la plataforma, y detener el equipo (NO OPERAR) ante una falla vital.',
  sections: PREUSO_PLATAFORMA_ELEVADORA_SECTIONS,
})
