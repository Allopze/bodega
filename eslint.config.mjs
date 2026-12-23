import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { builtinRules } from "eslint/use-at-your-own-risk";

// ── Architecture freeze rules ──────────────────────────────────────────────
// The live business logic is in lib/ and app/. The old modular migration
// (core/, modules/*/services, etc.) was pruned. modules/ now only keeps
// registry/manifest for navigation and permissions.
//
// These rules prevent importing stale code from the frozen module scaffolding.
// See AGENTS.md and modules/README.md for context.

// ── Copias de `no-restricted-imports` con nombre propio ─────────────────────
// En flat config, dos bloques que configuran la MISMA regla para el mismo archivo no se
// suman: el último reemplaza al anterior. El bloque de `node:path` (storage) anulaba así,
// sin aviso, las restricciones del design system (sonner, form-kit, modules/*, core/) en
// todo app/, components/ y lib/ (`eslint --print-config` lo mostraba, 2026-12-18). Cada
// familia de restricciones usa su propia copia de la regla y ya no se pisan.
const restrictedImportsRule = builtinRules.get("no-restricted-imports");

// Patrones al estilo .gitignore: uno sin barra («motion») calza con cualquier segmento y
// atraparía `@/lib/motion`; por eso el paquete raíz va con regex anclada.
const MOTION_IMPORT_RESTRICTION = {
  regex: "^(motion|framer-motion)(/.*)?$",
  message:
    "[motion] Sin librerías de animación por JS: anima con CSS y los tokens --duration-*/--ease-*, o con Element.animate y MOTION_MS de @/lib/motion (DESIGN.md § Motion).",
};
const AUTO_ANIMATE_IMPORT_RESTRICTION = {
  regex: "^@formkit/auto-animate(/.*)?$",
  message:
    "[motion] Usa useListMotion de @/lib/hooks/use-list-motion: fija la duración y la curva de los tokens. Nunca en DataTable ni en listas largas (DESIGN.md § Motion).",
};

/** Regla ESLint custom: detecta .orderBy(sql`alias desc`) donde el "alias"
 *  no existe en el SQL generado porque Drizzle no alía los sql`...` fragments.
 *  Ver: https://github.com/drizzle-team/drizzle-orm/discussions/…
 *  El patrón seguro siempre interpola ${drizzleColumn} dentro del template. */
const noSqlAliasOrderBy = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Usa desc(alias) o asc(alias) en vez de sql`alias desc`. Drizzle no alía sql`...` fragments en el SQL generado.',
    },
    schema: [],
  },
  create(context) {
    return {
      TaggedTemplateExpression(node) {
        // Solo tagged templates con tag `sql`
        if (node.tag.type !== "Identifier" || node.tag.name !== "sql") return;
        // Si tiene interpolaciones (${...}), es seguro
        if (node.quasi.expressions.length > 0) return;
        const raw = node.quasi.quasis[0]?.value?.raw?.trim();
        if (!raw) return;

        // Match: simpleIdentifier asc|desc  (ej. "totalLiters desc")
        const match = raw.match(/^([a-z_][a-zA-Z0-9_]*)\s+(asc|desc)$/i);
        if (!match) return;

        context.report({
          node,
          message:
            'Usa desc(alias) o asc(alias) en vez de sql`{{ alias }} {{ dir }}`. Drizzle no alía sql`...` fragments en el SQL generado.',
          data: { alias: match[1], dir: match[2] },
        });
      },
    };
  },
};

/** Regla ESLint custom: prohíbe `toLocaleString`/`toLocaleDateString`/
 *  `toLocaleTimeString` sin locale explícito en componentes .tsx.
 *
 *  Sin locale usan el del runtime: el del servidor (contenedor en UTC/en-US) no
 *  coincide con el del navegador, así que el texto renderizado difiere y React
 *  lanza el error #418 de hidratación. Pasó de verdad en 4 rutas
 *  (admin/notificaciones, admin/seguridad, admin/folios) y `AGENTS.md` ya lo
 *  prohibía en prosa sin nada que lo hiciera cumplir.
 *  Usa formatDate/formatDateTime de @/lib/utils, que fijan la zona de Chile.
 *
 *  `toLocaleTimeString` se prohíbe SIEMPRE, también con locale explícito: en es-CL
 *  rinde «12:00 p. m.» y el espacio de «p. m.» depende de la versión de ICU (no
 *  separable en Node 22 / ICU 76, normal en Chromium), así que servidor y navegador
 *  siguen difiriendo y vuelve el #418. Pasó en /bodega?vista=kardex (2026-12-03):
 *  `toLocaleTimeString("es-CL", …)` pasaba esta regla y rompió el E2E de notas de pedido. */
const noBareToLocale = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Usa formatDate/formatDateTime de @/lib/utils en vez de toLocale*String() sin locale: el locale del runtime difiere entre servidor y navegador y rompe la hidratación.",
    },
    schema: [],
  },
  create(context) {
    const BANNED = new Set(["toLocaleString", "toLocaleDateString", "toLocaleTimeString"]);
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression") return;
        if (callee.property.type !== "Identifier") return;
        if (!BANNED.has(callee.property.name)) return;
        if (callee.property.name === "toLocaleTimeString") {
          context.report({
            node,
            message:
              "toLocaleTimeString() depende de la versión de ICU del runtime (servidor y navegador no coinciden en «p. m.») y rompe la hidratación (React #418), aun con locale. Usa formatDateTime de @/lib/utils.",
          });
          return;
        }
        // Con locale explícito es determinista y está permitido.
        if (node.arguments.length > 0) return;
        context.report({
          node,
          message:
            "{{ name }}() sin locale usa el del runtime y rompe la hidratación (React #418). Usa formatDate/formatDateTime de @/lib/utils.",
          data: { name: callee.property.name },
        });
      },
    };
  },
};

// ── Rule: ban raw <Badge variant={...}> driven by a local state/variant map ──
// El vocabulario de variant puede vivir en MetaBadge/state-badge.tsx o en
// wrappers canónicos del dominio (ej. StateBadge). Este rule está diseñado para
// ser conservador: reporta solo cuando el valor de `variant` parece derivarse de
// un mapa/local helper en vez de invocar directamente a una primitiva canónica.
// Nota importante: el detector `hasLocalVariantMapPattern` también reporta
// variant conditionally-driven (ternarios/conjunción lógica) porque esos son
// típicamente los reemplazos más naturales de MetaBadge/metaFor.
const noRawBadgeVariantMap = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Prohíbe montar <Badge variant={...}> a partir de un mapa de estado/variant local; usa MetaBadge (ver components/states/state-badge.tsx) o el wrapper canónico del dominio.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (context.getFilename().endsWith("components/states/state-badge.tsx")) return;
        if (node.name.type !== "JSXIdentifier") return;
        if (node.name.name !== "variant") return;
        if (node.parent?.type !== "JSXOpeningElement") return;
        const openingElement = node.parent;
        if (openingElement.name.type !== "JSXIdentifier") return;
        if (openingElement.name.name !== "Badge") return;

        const value = node.value;
        if (!value) return;
        if (value.type !== "JSXExpressionContainer") return;
        const expr = value.expression;
        if (!expr) return;

        if (!hasLocalVariantMapPattern(expr)) {
          return;
        }

        context.report({
          node,
          message:
            "No uses <Badge variant={…}> con un mapa de estado/variant local; reemplaza por MetaBadge (components/states/state-badge.tsx) o usa el wrapper canónico del dominio.",
        });
      },
    };
  },
};

function hasLocalVariantMapPattern(expr) {
  if (expr.type === "Identifier") {
    return false;
  }

  if (expr.type === "CallExpression") {
    if (expr.callee.type === "Identifier") {
      const name = expr.callee.name;
      if (/BadgeVariant|variantFor|getBadgeVariant|variantOf|statusVariant/i.test(name)) {
        return true;
      }
    }
    return false;
  }

  if (expr.type === "MemberExpression") {
    const property = expr.property;
    if (!property) return false;
    const propertyName = property.type === "Identifier" ? property.name : null;
    if (!propertyName) return false;

    if (/variant|variantField/.test(propertyName)) {
      return true;
    }
    if (expr.object.type === "Identifier") {
      const name = expr.object.name;
      if (/map|variant|status|meta|badge/i.test(name)) {
        return true;
      }
    }
    return false;
  }

  if (expr.type === "ConditionalExpression" || expr.type === "LogicalExpression") {
    return true;
  }

  return false;
}

// ── Rule: escala tipográfica (auditoría UX-05 / UX-15, 2026-11-07) ──────────
// `uppercase` en un rótulo o cabecera y `text-[9px]`/`text-[10px]` rompen el
// sistema: los rótulos son caja de oración (`text-eyebrow`, `th-type`) y el
// piso de texto es 11px (`text-2xs`). Revisa cada literal de cadena y cada
// fragmento de plantilla que parezca una lista de clases de Tailwind y reporta el
// token completo —también con prefijo de variante: `sm:uppercase`, `hover:text-[10px]`—.
// Los tokens que sólo CONTIENEN la palabra (`text-uppercase-foo`) no calzan.
const TYPE_SCALE_TOKEN = /(^|\s)(?:[^\s:]+:)*(uppercase|text-\[(?:9|10)px\])(?=\s|$)/;

// ── Rule: medidas arbitrarias de la escala (UIUX-259 / SCN-06) ───────────────
// `text-[13px]`, `text-[1.375rem]`, `text-[28px]`: la escala con nombre ya cubre
// esos tamaños, así que una medida a mano es una clase que no sigue al token
// cuando la escala cambie. Única excepción `text-[1rem]`: en un campo de texto
// es lo que evita el zoom de iOS al enfocarlo (`components/ui/input.tsx`), y un
// tamaño de control, no de la escala.
//
// "error" desde el 2026-12-08: el barrido de UIUX-259 dejó el árbol en cero
// (22 usos en 15 archivos, con el interlineado medido antes y después). Igual
// que hicieron `no-raw-badge-variant-map` y `ui-type-scale`.
const ARBITRARY_MEASURE_TOKEN = /(^|\s)(?:[^\s:]+:)*(text-\[(?!(?:1|1\.0|1\.00)rem\])[\d.]+(?:px|rem)\])(?=\s|$)/;

const uiTypeScaleMeasure = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Prohíbe medidas arbitrarias en `text-[…]` (`text-[13px]`, `text-[1.375rem]`) salvo `text-[1rem]`: usa la escala con nombre de app/globals.css.",
    },
    schema: [],
  },
  create(context) {
    function check(node, text) {
      if (typeof text !== "string" || text.length === 0) return;
      const match = ARBITRARY_MEASURE_TOKEN.exec(text);
      if (!match) return;
      context.report({
        node,
        message:
          "`{{ token }}` es una medida fuera de la escala tipográfica. Usa `text-2xs` (11px), `text-xs` (12px), `text-sm` (13px), `text-base` (15px), `text-lg` (17px) o `text-xl` (22px); la única medida arbitraria permitida es `text-[1rem]` en un campo de texto (evita el zoom de iOS).",
        data: { token: match[2] },
      });
    }
    return {
      Literal(node) {
        if (node.parent?.type === "TSLiteralType") return;
        check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

const uiTypeScale = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Prohíbe `uppercase`, `text-[9px]` y `text-[10px]` en clases de Tailwind: usa text-eyebrow/th-type (caja de oración) y text-2xs (11px).",
    },
    schema: [],
  },
  create(context) {
    function check(node, text) {
      if (typeof text !== "string" || text.length === 0) return;
      const match = TYPE_SCALE_TOKEN.exec(text);
      if (!match) return;
      const token = match[2];
      context.report({
        node,
        message:
          token === "uppercase"
            ? "`uppercase` está fuera del sistema tipográfico: los rótulos y cabeceras van en caja de oración. Usa `text-eyebrow` (rótulo) o `th-type` (cabecera de tabla) de app/globals.css."
            : "`{{ token }}` está bajo el piso legible de 11px. Usa `text-2xs` (11px) o `text-xs` (12px).",
        data: { token },
      });
    }
    return {
      Literal(node) {
        // Los tipos literales de TS (`"uppercase" | "none"`) no son clases.
        if (node.parent?.type === "TSLiteralType") return;
        check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

// ── Rule: `value={String(n)}` en tiles de cifra (auditoría UX-06) ───────────
// `KpiCard` y `SummaryBar` reciben el número y lo formatean
// (es-CL, separador de miles). Pasar `String(n)` lo esquiva y deja «2246» junto a
// «$1.171.436». Sólo mira `value={String(...)}` en el JSX de estos componentes;
// las filas de `stats` de `SummaryBar` son objetos y no se inspeccionan.
const KPI_VALUE_COMPONENTS = new Set(["KpiCard", "SummaryBar"]);

const noStringKpiValue = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Prohíbe value={String(...)} en KpiCard/SummaryBar: pasa el número y el componente lo formatea (es-CL).",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "value") return;
        const opening = node.parent;
        if (opening?.type !== "JSXOpeningElement") return;
        if (opening.name.type !== "JSXIdentifier" || !KPI_VALUE_COMPONENTS.has(opening.name.name)) return;
        const value = node.value;
        if (value?.type !== "JSXExpressionContainer") return;
        const expr = value.expression;
        if (expr?.type !== "CallExpression") return;
        if (expr.callee.type !== "Identifier" || expr.callee.name !== "String") return;
        context.report({
          node,
          message:
            "No pases `value={String(n)}` a <{{ name }}>: pasa el número y el componente lo formatea con separador de miles (es-CL).",
          data: { name: opening.name.name },
        });
      },
    };
  },
};

/** grupo B de la auditoría 2026-08-16: calcular HOY en UTC.
 *
 *  Se restringe a la forma "ahora mismo" (`new Date()` sin argumentos) y no a
 *  `getUTCFullYear()`/`toISOString().slice(0,10)` en general: sobre una fecha ya
 *  normalizada con `Date.UTC(...)` esos métodos son la aritmética correcta (ver
 *  `addDaysToPlainDate` en lib/utils.ts) y prohibirlos obligaría a ~40
 *  excepciones por ruta, que es una regla apagada donde importa. Lo que nunca
 *  es correcto es preguntarle a UTC qué día es hoy: entre las 20:00 y la
 *  medianoche chilena contesta mañana. Usa todayInChile()/codeYear(). */
const UTC_TODAY_RESTRICTIONS = [
  {
    selector:
      "CallExpression[callee.property.name='slice'][callee.object.callee.property.name='toISOString'][callee.object.callee.object.type='NewExpression'][callee.object.callee.object.callee.name='Date'][callee.object.callee.object.arguments.length=0]",
    message:
      "new Date().toISOString().slice(0,10) es el día en UTC: entre las 20:00 y la medianoche chilena adelanta la fecha. Usa todayInChile() de @/lib/utils.",
  },
  {
    selector:
      "MemberExpression[object.callee.property.name='split'][object.callee.object.callee.property.name='toISOString'][object.callee.object.callee.object.type='NewExpression'][object.callee.object.callee.object.callee.name='Date'][object.callee.object.callee.object.arguments.length=0]",
    message:
      'new Date().toISOString().split("T")[0] es el día en UTC: entre las 20:00 y la medianoche chilena adelanta la fecha. Usa todayInChile() de @/lib/utils.',
  },
  {
    selector:
      "CallExpression[callee.property.name='getUTCFullYear'][callee.object.type='NewExpression'][callee.object.callee.name='Date'][callee.object.arguments.length=0]",
    message:
      "new Date().getUTCFullYear() es el año en UTC: la noche del 31 de diciembre chileno ya es el año siguiente. Usa codeYear() de @/lib/utils.",
  },
];

/** Hueco de `UTC_TODAY_RESTRICTIONS`: la fecha guardada en una variable se escapa.
 *
 *  `const hoy = new Date(); hoy.toISOString().slice(0, 10)` es el mismo bug que
 *  la forma en línea —entre las 20:00 y la medianoche chilena contesta mañana—
 *  pero ningún selector de `no-restricted-syntax` lo ve, porque ya no hay un
 *  `new Date()` dentro de la expresión. Esta regla sigue el binding: marca el
 *  declarado con `new Date()` **sin argumentos** (eso es «ahora», no una fecha
 *  normalizada) usado con `toISOString().slice/split` o con los accesores
 *  `getUTC…` y `setUTC…`.
 *
 *  Sin falsos positivos por diseño: `new Date(Date.UTC(...))`, `new Date(ms)` y
 *  `new Date(str)` llevan argumento —son aritmética de fecha plana, la forma
 *  correcta— y no entran. Tests y scripts quedan fuera por la regla de
 *  configuración, igual que en `UTC_TODAY_RESTRICTIONS`. */
const noUtcTodayVariable = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Prohíbe guardar `new Date()` en una variable y leerla en UTC (`toISOString().slice/split`, `getUTC*`, `setUTC*`): eso es preguntarle a UTC qué día es hoy.",
    },
    schema: [],
    messages: {
      isoSlice:
        "`{{ name }}` es `new Date()` y leerlo con `toISOString().slice(0,10)` da el día en UTC: entre las 20:00 y la medianoche chilena adelanta la fecha. Usa todayInChile() de @/lib/utils.",
      isoSplit:
        '`{{ name }}` es `new Date()` y leerlo con `toISOString().split("T")[0]` da el día en UTC: entre las 20:00 y la medianoche chilena adelanta la fecha. Usa todayInChile() de @/lib/utils.',
      utcAccessor:
        "`{{ name }}` es `new Date()` y `{{ property }}` lo lee o lo mueve en UTC: la noche chilena ya es otro día. Usa todayInChile()/addDaysToPlainDate() de @/lib/utils sobre una fecha plana.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const suspects = [];

    /** Qué operación en UTC hace la referencia, o `null` si no es ninguna. */
    function utcTodayUse(identifier) {
      const member = identifier.parent;
      if (member?.type !== "MemberExpression" || member.object !== identifier) return null;
      const property = member.property.type === "Identifier" ? member.property.name : null;
      if (!property) return null;

      if (/^(?:get|set)UTC[A-Z]/.test(property)) {
        const call = member.parent;
        if (call?.type !== "CallExpression" || call.callee !== member) return null;
        return { messageId: "utcAccessor", property };
      }
      if (property !== "toISOString") return null;

      const isoCall = member.parent;
      if (isoCall?.type !== "CallExpression" || isoCall.callee !== member) return null;
      const outer = isoCall.parent;
      if (outer?.type !== "MemberExpression" || outer.object !== isoCall) return null;
      const outerProperty = outer.property.type === "Identifier" ? outer.property.name : null;
      if (outerProperty === "slice") return { messageId: "isoSlice", property: outerProperty };
      if (outerProperty === "split") return { messageId: "isoSplit", property: outerProperty };
      return null;
    }

    return {
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier") return;
        const init = node.init;
        if (init?.type !== "NewExpression") return;
        if (init.callee.type !== "Identifier" || init.callee.name !== "Date") return;
        // Con argumento es una fecha ya normalizada (`Date.UTC`, ms, ISO): no es «hoy».
        if (init.arguments.length !== 0) return;
        suspects.push(node);
      },
      "Program:exit"() {
        for (const declarator of suspects) {
          const name = declarator.id.name;
          const variable = sourceCode.getScope(declarator).set.get(name);
          if (!variable) continue;
          for (const reference of variable.references) {
            const use = utcTodayUse(reference.identifier);
            if (!use) continue;
            context.report({
              node: reference.identifier,
              messageId: use.messageId,
              data: { name, property: use.property },
            });
          }
        }
      },
    };
  },
};


/** Hitos de la preventiva (UI-PAN-6): el hito se guarda, no se deduce de la lectura. Ver
 *  lib/mantencion/milestones.ts. `legacyPointForReading` (la antigua `suggestInterval`) sólo la usan
 *  los archivos de MILESTONE_LEGACY_ALLOWED; `lib/mantencion/__tests__/schedule.test.ts` repite la
 *  lista con una prueba arquitectónica. */
const LEGACY_POINT_RESTRICTION = {
  selector: "ImportSpecifier[imported.name='legacyPointForReading']",
  message:
    "[hitos] No deduzcas el hito de la lectura redondeada: usa lib/mantencion/milestones.ts (el hito se guarda). legacyPointForReading sólo sirve al ancla, a los payloads antiguos, al backfill y al estado «por confirmar».",
}
const MILESTONE_LEGACY_ALLOWED = [
  "lib/mantencion/status.ts",
  "lib/mantencion/client/flow-lecture.ts",
  "lib/services/mantencion/records-create-milestone.ts",
]

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "test-results/**",
    "audit/**",
    // Scratches de QA local (scripts desechables, ya ignorados por git).
    ".tmp/**",
    // Worktrees de sesión: son copias completas del repo, así que lintearlas
    // duplica cada archivo y además aplica las reglas a las rutas que esta
    // misma lista excluye en la raíz (`referencia/**`, `odoo-19.0/**`), que
    // bajo el prefijo del worktree ya no calzan. `.gitignore` las excluye
    // desde 1ae474e4; sin esta entrada el pre-commit fallaba con ~160 errores
    // ajenos al cambio y ningún commit podía aterrizar.
    ".claude/worktrees/**",
    // Igual para los worktrees en `.worktrees/` (2026-12-10: los 20 errores de
    // `.worktrees/ajustes` tumbaban el pre-commit de otra rama).
    ".worktrees/**",
    "next-env.d.ts",
    "app_cumplimiento/**",
    // Proyectos externos de referencia; no forman parte de la aplicación.
    "erpnext-develop/**",
    // Bloques de dashboard de referencia (Efferd/shadcn) copiados en local para
    // el rediseño del tablero; `.gitignore` los excluye, ESLint no lo lee.
    "dashboards-referencia/**",
    "odoo-19.0/**",
    // Muestra estática de composición visual (no es código de la app).
    "referencia/**",
    // Proyecto aparte de OnWay (su propio package.json y node_modules); vive en la
    // raíz pero no se versiona (`.git/info/exclude`), así que ningún `git status`
    // lo delata y los globs `**` del repo lo recorren igual.
    "referencia-resolver-onway/**",
    // Proyecto aparte de peajes (su propio git y node_modules); los perfiles de
    // navegador que guarda en `data/` sumaban 221 errores y tumbaban el pre-commit.
    "peajes-scrapper/**",
  ]),
  {
    plugins: {
      local: {
        rules: {
          "no-sql-alias-order-by": noSqlAliasOrderBy,
          "no-bare-to-locale": noBareToLocale,
          "no-raw-badge-variant-map": noRawBadgeVariantMap,
          "ui-type-scale": uiTypeScale,
          "ui-type-scale-measure": uiTypeScaleMeasure,
          "no-string-kpi-value": noStringKpiValue,
          "no-utc-today-variable": noUtcTodayVariable,
          "design-system-imports": restrictedImportsRule,
          "motion-imports": restrictedImportsRule,
        },
      },
    },
    rules: {
      "local/no-sql-alias-order-by": "error",
      "local/no-bare-to-locale": "error",
      "local/no-raw-badge-variant-map": "error",
      "no-restricted-syntax": ["error", ...UTC_TODAY_RESTRICTIONS, LEGACY_POINT_RESTRICTION],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "react-hooks/set-state-in-effect": "off",
    },
  },
  // ── Escala tipográfica y cifras de tile (UX-04…UX-06, UX-15) ────────────────
  // Las dos están en "error" (como `no-raw-badge-variant-map`): los barridos
  // dejaron el árbol en cero.
  //
  // `ui-type-scale` exime las superficies con su propio sistema tipográfico:
  // - PDF y vistas de impresión (`components/pdf`, `app/(print)`): documentos en
  //   papel, donde las mayúsculas de cabecera son convención de formulario.
  // - App del mecánico (`app/(mecanico)`, `components/mantencion/app`): su propia
  //   hoja de estilos, pensada para uso en terreno con guantes y sol.
  // - Tests, E2E y scripts: citan clases como datos.
  //
  // Las dos reglas cubren `**/*.ts` además de `**/*.tsx` (UIUX-259): un
  // `className` armado en un módulo `.ts` —un mapa de tonos, una tabla de clases
  // por variante— escapaba por la extensión, no por el contenido.
  {
    files: ["**/*.{ts,tsx}"],
    ignores: [
      "components/pdf/**",
      "app/(print)/**",
      "app/(mecanico)/**",
      "components/mantencion/app/**",
      "**/*.test.{ts,tsx}",
      "**/__tests__/**",
      "e2e/**",
      "scripts/**",
    ],
    // "error" desde que el barrido del 2026-11-07 dejó el árbol en cero.
    rules: { "local/ui-type-scale": "error" },
  },
  // `ui-type-scale-measure`: "error" desde que el barrido de medidas arbitrarias
  // (UIUX-259, 2026-12-08) dejó el árbol en cero. Las superficies con sistema
  // tipográfico propio quedan fuera igual que en la regla anterior.
  {
    files: ["**/*.{ts,tsx}"],
    ignores: [
      "components/pdf/**",
      "app/(print)/**",
      "app/(mecanico)/**",
      "components/mantencion/app/**",
      "**/*.test.{ts,tsx}",
      "**/__tests__/**",
      "e2e/**",
      "scripts/**",
    ],
    rules: { "local/ui-type-scale-measure": "error" },
  },
  {
    files: ["**/*.tsx"],
    ignores: ["**/*.test.tsx", "**/__tests__/**", "e2e/**", "scripts/**"],
    rules: { "local/no-string-kpi-value": "error" },
  },
  // ── Excepciones del día civil (UTC_TODAY_RESTRICTIONS) ────────────────────
  // Tests: varios usan la forma UTC como CONTROL —`prevention-dia-civil-chileno`
  // afirma que a las 23:00 de Chile `new Date().toISOString().slice(0,10)` da el
  // día siguiente, que es justo el bug que la regla previene—. Prohibirla ahí
  // borraría la prueba de que el bug existía.
  // scripts/: herramientas fuera de la aplicación (mantención puntual, nombre
  // del directorio de capturas); no escriben datos que un fiscalizador lea.
  {
    files: [
      "**/*.test.ts",
      "**/*.test.tsx",
      "**/__tests__/**/*.{ts,tsx}",
      "scripts/**/*.{ts,tsx,mjs}",
      "e2e/**/*.{ts,tsx}",
    ],
    rules: { "no-restricted-syntax": "off", "local/no-utc-today-variable": "off" },
  },
  // ── Día civil en variable (`no-utc-today-variable`) ──────────────────────
  // Mismo alcance y mismas exenciones que la forma en línea: la regla cubre el
  // hueco de `const X = new Date()` seguido de una lectura en UTC, que ningún
  // selector de `no-restricted-syntax` alcanza.
  {
    files: ["**/*.{ts,tsx}"],
    ignores: [
      "**/*.test.{ts,tsx}",
      "**/__tests__/**",
      "scripts/**",
      "e2e/**",
    ],
    rules: { "local/no-utc-today-variable": "error" },
  },
  // ── Hitos: los pocos archivos que sí pueden usar legacyPointForReading ─────
  {
    files: MILESTONE_LEGACY_ALLOWED,
    rules: { "no-restricted-syntax": ["error", ...UTC_TODAY_RESTRICTIONS] },
  },
  // ── Design system: el feedback pasa siempre por el wrapper de toast ────────
  // lib/toast.ts añade barra de progreso y duración de error consistentes.
  // Importar `toast` de "sonner" directamente se salta ese comportamiento.
  // Excepciones: el propio wrapper y los dos layouts que montan <Toaster>.
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    ignores: ["lib/toast.ts", "app/(app)/layout.tsx", "app/(public)/layout.tsx"],
    rules: {
      "local/design-system-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/modules/*/services/*",
                "@/modules/*/actions/*",
                "@/modules/*/schema",
                "@/modules/*/validation",
              ],
              message:
                "[freeze] No importes las copias stale de modules/*. Fuente de verdad: lib/ + app/ (ver modules/README.md).",
            },
            {
              group: ["@/core/*", "@/core"],
              message:
                "[freeze] core/ fue removido; usa las primitivas equivalentes en lib/.",
            },
            {
              group: ["**/*-form-kit*", "**/form-kit*"],
              message:
                "[design-system] No crees ni importes archivos form-kit locales. Usa useOperation de @/lib/hooks/use-operation y Field de @/components/ui/field (ver AGENTS.md).",
            },
          ],
          paths: [
            {
              name: "sonner",
              importNames: ["toast"],
              message:
                "[design-system] Importa `toast` desde @/lib/toast, no de sonner: el wrapper fija la duración y la barra de progreso de los errores.",
            },
          ],
        },
      ],
    },
  },
  // ── Movimiento: CSS y tokens, sin librerías de animación (DESIGN.md § Motion) ──
  // Motion/framer-motion no se usa (se probó en la app del mecánico: ~60 kB por un gesto).
  // AutoAnimate sólo a través de `useListMotion`, que fija la duración y la curva de los tokens.
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    ignores: ["lib/hooks/use-list-motion.ts"],
    rules: {
      "local/motion-imports": ["error", { patterns: [MOTION_IMPORT_RESTRICTION, AUTO_ANIMATE_IMPORT_RESTRICTION] }],
    },
  },
  {
    files: ["lib/hooks/use-list-motion.ts"],
    rules: { "local/motion-imports": ["error", { patterns: [MOTION_IMPORT_RESTRICTION] }] },
  },
  // ── La ruta de un archivo almacenado se arma en un solo lugar ─────────────
  // Turbopack evalúa `path.join` como patrón de archivo y traza todo lo que calce;
  // con un primer argumento de runtime, el patrón globea el proyecto entero. Así
  // `.next/standalone` llegó a 2,5 GB con 10.316 archivos subidos por usuarios dentro
  // del artefacto de despliegue. `resolveStorageFile` (lib/storage/config.ts) encapsula
  // ese join con el `turbopackIgnore` —que es léxico y por eso no se puede delegar— y
  // además valida el nombre.
  //
  // Las excepciones son rutas que NO son del almacenamiento de la app (BACKUP_DIR,
  // process.cwd(), tessdata, assets de public/) o usos de string puro (extname/basename).
  {
    files: ["app/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    ignores: [
      "lib/storage/**",
      "lib/testing/**",
      "**/*.test.{ts,tsx}",
      "**/__tests__/**",
      // Rutas del host o de assets, no del almacenamiento de la app.
      "app/(app)/admin/backups/actions.ts",
      "lib/services/backup-run.ts",
      "**/oc-pdfcn-render.ts",
      "lib/services/platform-health.ts",
      "lib/services/purchasing-module/invoice-ocr.ts",
      // Volumen Docker propio del scraper de OnWay (sesión de Auth0), fuera de
      // STORAGE_PATH a propósito: no se respalda. Usa `turbopackIgnore` igual.
      "lib/integrations/onway/onway-profile.ts",
      // Igual con los portales de peaje: volumen propio del servicio `peajes`, que corre fuera de Next
      // (scripts/peajes-worker.ts). La aplicación sólo usa su modelo de dominio, que no toca el disco.
      "lib/fleet/tolls/portales/**",
      // Sirve el worker de MapLibre desde node_modules (con turbopackIgnore).
      "app/vendor/maplibre/**/route.ts",
      // Sólo manipulan el nombre (extname/basename), nunca arman una ruta de escritura.
      "app/api/prevencion/documentacion/bulk-download/route.ts",
      "lib/requests/request-service-module/add-quotation.ts",
      "lib/services/prevention-documents/utils.ts",
      "lib/services/prevention-sensitive-files.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "node:path",
              message:
                "[storage] No armes rutas de archivos almacenados con path.join: usa resolveStorageFile() de @/lib/storage/config. Sin su `turbopackIgnore` el build mete el repositorio entero —incluidos los archivos subidos por usuarios— en .next/standalone.",
            },
          ],
        },
      ],
    },
  },
  {
    // Código vendorizado de pdfcn (ver components/pdf/README.md). Sus `<img>` y
    // demás etiquetas no son DOM: son primitivas que el renderer de Takumi
    // interpreta para componer el PDF, así que las reglas pensadas para páginas
    // web no aplican. Se limita a este árbol para no relajarlas en la app.
    files: ["components/pdf/**/*.{ts,tsx}"],
    // Los `eslint-disable` que trae el original apuntan a la configuración de
    // upstream; aquí sobran, pero borrarlos sólo aumenta la diferencia con el
    // registro sin ganar nada.
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      "@next/next/no-img-element": "off",
      "jsx-a11y/alt-text": "off",
    },
  },
]);

export default eslintConfig;
