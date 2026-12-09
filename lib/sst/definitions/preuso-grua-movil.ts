import type { ChecklistDefinition, ChecklistSection } from '../types'
import { PREUSO_OBSERVATIONS_SECTION, chequeo, datosEquipoSection, preusoDefinition } from './preuso-izaje-common'

/**
 * Chequeo preuso de grúa móvil o grúa pluma (Tanda 3, CTL-01 y CTL-03).
 * Ítems vitales (daño fatal): limitador de carga, gancho y pestillo, cable de
 * izaje, estabilizadores, distancia a líneas eléctricas, frenos y dirección.
 */
export const PREUSO_GRUA_MOVIL_SECTIONS: ChecklistSection[] = [
  datosEquipoSection(),
  {
    id: 'documentos_grua',
    title: '1. Documentos y certificación',
    description: 'La certificación del equipo y la tabla de carga son exigencia del mandante [MANDANTE] o buena práctica [BP].',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('certificacion_grua', 'Certificación de la grúa vigente.', 'grave'),
      chequeo('revision_tecnica', 'Revisión técnica vigente.', 'grave'),
      chequeo('tabla_carga_cabina', 'Tabla de carga del fabricante legible y a la vista del operador.', 'grave'),
      chequeo('operador_autorizado', 'El operador está autorizado por la empresa para operar esta grúa.', 'grave'),
    ],
  },
  {
    id: 'dispositivos_izaje',
    title: '2. Dispositivos de seguridad del izaje',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('limitador_carga', 'Limitador de carga (indicador de momento) operativo.', 'fatal'),
      chequeo('gancho_pestillo', 'Gancho sin deformación ni grietas y pestillo de seguridad funcionando.', 'fatal'),
      chequeo('cable_izaje', 'Cable de izaje sin hilos cortados, aplastamientos, nudos ni corrosión.', 'fatal'),
      chequeo('indicador_radio_angulo', 'Indicador de radio o ángulo de pluma legible y funcionando.', 'grave'),
      chequeo('accesorios_izaje', 'Accesorios de izaje (eslingas, grilletes) con certificado vigente y en buen estado.', 'fatal'),
    ],
  },
  {
    id: 'estabilidad_grua',
    title: '3. Estabilidad y entorno',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('estabilizadores', 'Estabilizadores extendidos por completo, con placas de apoyo y sobre terreno firme.', 'fatal'),
      chequeo('nivelacion', 'Grúa nivelada según el indicador del equipo.', 'grave'),
      chequeo('area_segregada', 'Área de izaje segregada y sin personas bajo la carga suspendida.', 'grave'),
      chequeo('distancia_lineas_electricas', 'Distancia a líneas eléctricas respetada según el plan de izaje.', 'fatal'),
    ],
  },
  {
    id: 'mecanica_grua',
    title: '4. Frenos, dirección e hidráulico',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('frenos', 'Frenos de servicio y de estacionamiento funcionando.', 'fatal'),
      chequeo('direccion', 'Dirección sin juego excesivo ni fugas.', 'fatal'),
      chequeo('sistema_hidraulico', 'Sistema hidráulico sin fugas en mangueras, cilindros ni conexiones.', 'grave'),
      chequeo('neumaticos', 'Neumáticos con presión y desgaste adecuados, sin cortes.', 'grave'),
    ],
  },
  {
    id: 'cabina_emergencia_grua',
    title: '5. Cabina y emergencia',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('cinturon_seguridad', 'Cinturón de seguridad del operador en buen estado.', 'grave'),
      chequeo('alarma_retroceso', 'Alarma de retroceso y bocina funcionando.', 'grave'),
      chequeo('luces_balizas', 'Luces y balizas funcionando.', 'moderado'),
      chequeo('extintor', 'Extintor vigente, cargado y accesible.', 'moderado'),
    ],
  },
  PREUSO_OBSERVATIONS_SECTION,
]

export const PREUSO_GRUA_MOVIL: ChecklistDefinition = preusoDefinition({
  code: 'preuso_grua_movil',
  title: 'Chequeo preuso de grúa móvil o pluma',
  subtitle: 'Antes de operar: uno por equipo y por turno.',
  applicableTo: 'Supervisor o jefe de faena junto al operador, en la puerta del equipo, desde el teléfono. Aplicable a cada grúa móvil o grúa pluma de la faena.',
  objective: 'Verificar antes de operar los dispositivos de seguridad del izaje, la estabilidad, los frenos y la certificación de la grúa, y detener el equipo (NO OPERAR) ante una falla vital.',
  sections: PREUSO_GRUA_MOVIL_SECTIONS,
})
