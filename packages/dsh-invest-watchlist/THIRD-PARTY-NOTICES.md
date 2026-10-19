# Third-party notices

## Highcharts Grid Lite

This package bundles **Highcharts Grid Lite v3.2.0**
(<https://www.highcharts.com/products/grid/>), © 2009–2026 Highsoft AS.

Highcharts Grid Lite is distributed under the Highcharts license; a commercial
license may be required depending on use. See <https://www.highcharts.com/license>.
The bundled copy is unmodified except for being loaded locally (no CDN at runtime).
The Highcharts credit rendered by the grid is kept visible.

## React

React and React DOM are peer dependencies provided by the DSH host; they are not
bundled.

## Lucide

This package bundles icons from **Lucide** (<https://lucide.dev>),
© Lucide Contributors, distributed under the ISC License. Only the icons used by
the watchlist UI are included; they are not loaded from a CDN at runtime.

## cryptocurrency-icons

The token marks in the asset column are generated from **cryptocurrency-icons
v0.18.1** (<https://github.com/atomiclabs/cryptocurrency-icons>), released under
CC0-1.0. The SVGs are inlined into `src/client/crypto-icons.ts` by
`scripts/gen-crypto-icons.mjs` at development time; the package is a
devDependency and is not shipped at runtime.
