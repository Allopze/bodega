/**
 * La segunda pauta km del fixture de Mantención (`mantencion-setup.ts`): nombre, sistema e ítems. Vive aparte, sin importar nada, porque
 * la leen el fixture (proceso de `e2e:setup`, con base de datos) y las specs (proceso de Playwright, que no debe arrastrar los servicios
 * de la aplicación con sólo nombrar una pauta).
 */
export const E2E_TWIN_SCHEDULE = {
  name: "Camiones gemelos E2E",
  group: "Gemelos E2E",
  items: ["Revisar sellos gemelos E2E", "Verificar torque gemelo E2E"],
} as const
