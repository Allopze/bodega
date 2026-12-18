/**
 * Estilos del historial de mantenciones de un equipo (vista previa y PDF A4). El `@page` coincide con el margen de
 * `a4PdfOptions()` por defecto y los colores van en hex porque el PDF no hereda los tokens de la plataforma.
 *
 * Un sistema chico, a propósito: tres grises de texto (principal #1d1d1b, secundario #4b4f54, apagado #6b6f73), seis
 * tamaños (9 · 10 · 12 · 16 · 22 · 28 px), pesos 400 a 600 y espacios en múltiplos de 4. El verde #14532d es el único
 * acento: el nombre del documento y los títulos de sección. Los cuatro colores por tipo de trabajo son los del
 * Panel y sólo viven en las barras y sus marcas.
 */
export const HISTORIAL_PRINT_STYLES = `
  @page { size: A4; margin: 12mm 12mm 20mm; }
  *, *::before, *::after { box-sizing: border-box; }
  html, body { background: #e9eeeb; }
  body { margin: 0; color: #1d1d1b; font-family: var(--font-sans), "Myriad Pro", system-ui, sans-serif; font-size: 10px; line-height: 1.5; }
  .sheet { width: 210mm; max-width: 100%; margin: 16px auto; padding: 12mm; background: #fff; }
  @media print {
    html, body { background: #fff; }
    .sheet { width: auto; margin: 0; padding: 0; }
  }
  @media (max-width: 600px) {
    .sheet { padding: min(12mm, 4vw); }
    td.nw { white-space: normal; }
  }
  .mono { font-family: var(--font-mono), ui-monospace, monospace; }
  .muted { color: #6b6f73; }
  strong { font-weight: 600; }

  .masthead { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-bottom: 8px; border-bottom: 1px solid #d5d9d7; }
  .masthead img { height: 28px; width: auto; display: block; }
  .masthead .doc { text-align: right; }
  .masthead .kind { font-family: var(--font-display), system-ui, sans-serif; font-size: 12px; font-weight: 600; color: #14532d; }
  .masthead .issued { color: #6b6f73; font-size: 9px; }

  .identity { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin: 16px 0 8px; break-inside: avoid; }
  .identity h1 { margin: 0; font-family: var(--font-display), system-ui, sans-serif; font-size: 28px; font-weight: 500; line-height: 1.1; letter-spacing: -0.01em; }
  .identity .plate { display: flex; flex-wrap: wrap; gap: 0 8px; margin: 4px 0 0; color: #4b4f54; font-size: 12px; }
  .identity .plate > span + span::before { content: "·"; margin-right: 8px; color: #6b6f73; }
  .identity .plate .mono { font-weight: 500; color: #1d1d1b; }
  .state { min-width: 152px; padding: 8px 12px; border-left: 4px solid #8b9096; background: #f2f4f3; }
  .state .label { color: #4b4f54; font-size: 9px; font-weight: 500; }
  .state .value { font-size: 16px; font-weight: 600; line-height: 1.3; }
  .state.ok { border-left-color: #1f7a4d; background: #e6f2eb; }
  .state.ok .value { color: #14532d; }
  .state.warn { border-left-color: #b26a00; background: #fbf0dc; }
  .state.warn .value { color: #6b3f00; }
  .state.bad { border-left-color: #b42318; background: #fbe6e2; }
  .state.bad .value { color: #7a1a10; }

  dl.meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px 16px; margin: 0 0 4px; padding: 8px 0 4px; border-top: 2px solid #1d1d1b; break-inside: avoid; }
  dl.meta > div { padding-bottom: 4px; border-bottom: 1px solid #e0e3e1; }
  dl.meta .wide { grid-column: span 2; }
  dl.meta dt { color: #4b4f54; font-size: 9px; font-weight: 500; }
  dl.meta dd { margin: 0; font-weight: 500; }

  /* La firma: la lectura actual como el contador de un odómetro u horómetro. */
  .meter { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; }
  .meter .drum { display: inline-flex; gap: 4px; }
  .meter .group { display: inline-flex; gap: 1px; }
  .meter .digit { display: inline-block; min-width: 12px; padding: 0 2px; border-radius: 2px; background: #1d1d1b; color: #fff; font-family: var(--font-mono), ui-monospace, monospace; font-size: 12px; font-weight: 500; line-height: 16px; text-align: center; font-variant-numeric: tabular-nums; }
  .meter .digit.tenth { background: #e0e3e1; color: #1d1d1b; }
  .meter .unit { font-family: var(--font-mono), ui-monospace, monospace; font-weight: 500; }
  .meter .when { color: #6b6f73; font-size: 9px; font-weight: 400; }

  h2 { margin: 16px 0 4px; padding-bottom: 4px; border-bottom: 1px solid #14532d; font-family: var(--font-display), system-ui, sans-serif; font-size: 12px; font-weight: 600; color: #14532d; break-after: avoid; }
  h2.break { break-before: page; }
  h3 { margin: 0 0 4px; font-size: 10px; font-weight: 600; color: #4b4f54; break-after: avoid; }
  p.note { margin: 4px 0 8px; color: #4b4f54; }
  p.foot { margin-top: 16px; padding-top: 8px; border-top: 1px solid #d5d9d7; font-size: 9px; color: #6b6f73; }
  p.warn { margin: 8px 0 0; padding: 4px 8px; border: 1px solid #8a4300; background: #fdf1e3; color: #5c2d00; }

  /* Una cifra lleva el documento; las otras cuatro la acompañan, más chicas y sin caja. */
  .figures { display: grid; grid-template-columns: 1.5fr repeat(4, 1fr); gap: 8px; margin: 8px 0; align-items: stretch; }
  .figure { padding: 8px 12px; border-left: 1px solid #e0e3e1; break-inside: avoid; }
  .figure .label { color: #4b4f54; font-size: 9px; font-weight: 500; }
  .figure .value { font-size: 16px; font-weight: 600; line-height: 1.3; font-variant-numeric: tabular-nums; }
  .figure .aside { color: #6b6f73; font-size: 9px; }
  .figure.lead { border: 1px solid #d5d9d7; border-radius: 4px; background: #fafbfa; }
  /* En negro, no en el verde de acento: junto a la barra, el verde se leería como «Preventiva». */
  .figure.lead .value { font-size: 22px; line-height: 1.2; }

  .mix { margin: 4px 0 0; break-inside: avoid; }
  .bar { display: flex; height: 8px; overflow: hidden; border-radius: 2px; background: #eef0ef; }
  .bar.empty { width: 2%; }
  .bar > span { display: block; height: 100%; }
  .mix .bar { height: 12px; border-radius: 4px; }
  ul.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 4px 0 0; padding: 0; list-style: none; }
  .dot { display: inline-block; width: 8px; height: 8px; margin-right: 4px; border-radius: 2px; vertical-align: 0; }

  table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; }
  thead { display: table-header-group; }
  th { text-align: left; font-size: 9px; font-weight: 500; color: #4b4f54; background: #f2f4f3; border-bottom: 1px solid #b4b8b6; padding: 4px 8px; }
  td { padding: 4px 8px; border-bottom: 1px solid #e0e3e1; vertical-align: top; }
  th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.nw { white-space: nowrap; }
  tr { break-inside: avoid; }
  td .sub { margin-top: 2px; color: #6b6f73; font-size: 9px; }

  table.years td { vertical-align: middle; }
  table.years .c-year { width: 40px; }
  table.years .c-bar { width: 32%; }

  .pair { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 12px; break-inside: avoid; }
  .pair table { margin: 0; }
  .pair td { padding: 4px; }

  table.works .c-date { width: 80px; }
  table.works .c-type { width: 80px; }
  table.works .c-read { width: 72px; }
  table.works .c-exec { width: 112px; }
  table.works .c-days { width: 64px; }
  table.works .c-hh { width: 44px; }
  table.works tbody tr:nth-child(even) td { background: #fafbfa; }
  .tag { white-space: nowrap; font-weight: 500; }
  .desc.pre { white-space: pre-line; }
  table.parts .c-date { width: 80px; }
`
