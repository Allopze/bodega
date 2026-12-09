import type { ChecklistDefinition, ChecklistSection } from '../types'
import { PREUSO_OBSERVATIONS_SECTION, chequeo, preusoDefinition } from './preuso-izaje-common'

/**
 * Chequeo preuso de accesorios de izaje: eslingas, estrobos, grilletes, ganchos,
 * cadenas y balancines (Tanda 3, CTL-01). Se responde «N/A» en los ítems de los
 * accesorios que no corresponden al que se revisa. Ítems vitales (daño fatal):
 * estado de eslingas, estrobos, grilletes, ganchos, cadenas y balancines, y
 * ausencia de reparaciones o soldaduras no autorizadas.
 */
export const PREUSO_ACCESORIOS_IZAJE_SECTIONS: ChecklistSection[] = [
  {
    id: 'datos_accesorio',
    title: 'Datos del accesorio',
    countsForCompliance: false,
    items: [
      { id: 'identificador_accesorio', label: 'Marca o código pintado del accesorio', kind: 'text', required: true, placeholder: 'Como figura en el catálogo de accesorios de izaje…' },
    ],
  },
  {
    id: 'identificacion_certificado',
    title: '1. Identificación y certificado',
    description: 'El certificado vigente del accesorio es exigencia del mandante [MANDANTE] o buena práctica [BP].',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('certificado_vigente', 'Certificado del accesorio vigente.', 'grave'),
      chequeo('carga_trabajo_marcada', 'Carga de trabajo segura (SWL o WLL) marcada y legible en el accesorio.', 'grave'),
      chequeo('capacidad_suficiente', 'La carga de trabajo del accesorio cubre el peso del plan de izaje.', 'fatal'),
    ],
  },
  {
    id: 'eslingas_estrobos',
    title: '2. Eslingas y estrobos',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('eslinga_estado', 'Eslinga sin cortes, costuras abiertas, quemaduras ni deformación del ojal.', 'fatal'),
      chequeo('estrobo_estado', 'Estrobo de cable sin hilos cortados, aplastamientos, nudos ni corrosión.', 'fatal'),
    ],
  },
  {
    id: 'grilletes_ganchos',
    title: '3. Grilletes, ganchos y cadenas',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('grillete_estado', 'Grillete con perno original bien ajustado, sin deformación ni desgaste.', 'fatal'),
      chequeo('gancho_pestillo', 'Gancho sin apertura, deformación ni grietas, y pestillo de seguridad funcionando.', 'fatal'),
      chequeo('cadena_estado', 'Cadena con eslabones sin alargamiento, muescas, grietas ni soldaduras.', 'fatal'),
      chequeo('balancin_estado', 'Balancín o viga de izaje sin deformaciones ni soldaduras fisuradas.', 'fatal'),
    ],
  },
  {
    id: 'reparaciones_almacenamiento',
    title: '4. Reparaciones y almacenamiento',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('sin_reparaciones', 'Sin reparaciones, soldaduras ni modificaciones no autorizadas por el fabricante.', 'fatal'),
      chequeo('almacenamiento', 'Guardado limpio, seco y colgado, sin contacto con el suelo ni con productos químicos.', 'leve'),
    ],
  },
  PREUSO_OBSERVATIONS_SECTION,
]

export const PREUSO_ACCESORIOS_IZAJE: ChecklistDefinition = preusoDefinition({
  code: 'preuso_accesorios_izaje',
  title: 'Chequeo preuso de accesorios de izaje',
  subtitle: 'Antes de cada izaje: uno por accesorio.',
  applicableTo: 'Rigger o supervisor de la maniobra, junto al operador de la grúa. Aplicable a cada eslinga, estrobo, grillete, gancho, cadena o balancín que se use en el izaje.',
  objective: 'Verificar antes de izar que cada accesorio tiene certificado vigente, carga de trabajo suficiente y buen estado, y retirarlo de servicio (NO OPERAR) ante una falla vital.',
  sections: PREUSO_ACCESORIOS_IZAJE_SECTIONS,
})
