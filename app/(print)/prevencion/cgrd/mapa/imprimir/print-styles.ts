/**
 * Hoja del mapa de riesgos a tamaño de exhibición: A3 horizontal (art. 62
 * DS 44: debe estar disponible en sitios visibles del lugar de trabajo).
 */
export const MAP_PRINT_STYLES = `
  @page { size: A3 landscape; margin: 10mm; }
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; background: #e9eeeb; color: #232522; font-family: var(--font-myriad), "Myriad Pro", Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-toolbar { max-width: 420mm; margin: 14px auto 10px; display: flex; gap: 8px; }
  .print-action { min-height: 34px; display: inline-flex; align-items: center; gap: 7px; padding: 0 13px; border-radius: 7px; font: inherit; font-size: 10pt; font-weight: 650; text-decoration: none; border: 1px solid transparent; cursor: pointer; }
  .print-action-primary { background: #2a6a45; color: #fff; }
  .print-action-secondary { background: #fff; color: #2a6a45; border-color: #b8c6bd; }
  .map-sheet { width: 420mm; max-width: 100%; margin: 0 auto 24px; padding: 8mm; background: #fff; display: flex; flex-direction: column; gap: 5mm; min-height: 277mm; }
  .map-sheet h1 { margin: 0; font-size: 22pt; }
  .map-sheet .company { font-size: 11pt; color: #45514a; }
  .map-plan { position: relative; border: 1px solid #b8c6bd; flex: 1 1 auto; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .map-plan-inner { position: relative; display: inline-block; max-width: 100%; }
  .map-plan-inner img { display: block; max-width: 100%; max-height: 190mm; width: auto; height: auto; }
  .map-marker { position: absolute; transform: translate(-50%, -50%); line-height: 0; }
  .map-bottom { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; font-size: 11pt; }
  .map-bottom h3 { margin: 0 0 2mm; font-size: 10pt; text-transform: uppercase; letter-spacing: .04em; }
  .map-bottom ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 3mm 8mm; }
  .map-signature { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10mm; margin-top: 2mm; font-size: 10pt; }
  .map-signature div { border-top: 1px solid #232522; padding-top: 1mm; }
  @media print {
    html, body { background: #fff; }
    .print-toolbar { display: none; }
    .map-sheet { width: auto; margin: 0; padding: 0; min-height: 0; }
  }
`
