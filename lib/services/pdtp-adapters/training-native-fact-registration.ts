/**
 * lib/services/pdtp-adapters/training-native-fact-registration.ts
 *
 * Registra el proveedor de hechos nativos de Capacitación en la reconciliación
 * de vínculos. Va en un archivo aparte porque necesita `link-reconciliation`
 * en tiempo de ejecución (para `registerPdtpNativeFactProvider`), y esa
 * reconciliación no puede importar de vuelta al conector sin crear un ciclo de
 * módulos (el registro quedaría en zona muerta temporal).
 *
 * Importar este módulo por efecto —`import "@/lib/services/pdtp-adapters/training-native-fact-registration"`—
 * desde quien use la reconciliación (la acción de servidor que la expone).
 */
import { registerPdtpNativeFactProvider } from "@/lib/services/pdtp/link-reconciliation"
import { trainingNativeFactProvider } from "./training-native-fact-provider"

registerPdtpNativeFactProvider("capacitacion_ocurrencia", trainingNativeFactProvider)
