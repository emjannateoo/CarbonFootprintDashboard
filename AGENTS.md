# figma-make-app

React + Vite + Tailwind CSS project running inside Figma Make.

## Development Server

A Vite development server is **already running** on `$PORT` (default 8443). You don't need to start it manually.

- Preview URL: The user can access the running app through the preview panel
- Hot reload: Changes to source files are reflected immediately

## Project Structure

CarbonScope: carbon footprint of one web page. The page is measured in Chromium (Playwright) and converted to CO₂ with the Sustainable Web Design v4 model in `shared/carbon.ts`. See README.md for the full layout and the reasons behind each technical choice.

- `shared/` - carbon formula, types and number formatting used by both server and UI
- `server/` - analysis API mounted in Vite (`api.ts`), analysis steps (`analyze.ts`), Chromium measurement (`measure.ts`), recommendations, SQLite store (`store.ts`, built-in `node:sqlite`), tests
- `src/App.tsx` - application shell (sidebar, form, tabs); `src/tabs/` one file per tab; `src/api.ts` API client; `src/ui.tsx` shared components
- `src/index.css` - global CSS and Tailwind CSS v4 import
- `vite.config.ts` - Vite configuration with React, Tailwind CSS v4, the CarbonScope API and Figma Make plugins
- Commands: `pnpm check` (types), `pnpm test` (Chromium tests), `pnpm build`, `pnpm browser:install`

## Dependencies

- Runtime: React 19, React DOM 19, Playwright (Chromium)
- Styling: Tailwind CSS v4 with the `@tailwindcss/vite` plugin
- Build tooling: Vite 8, TypeScript 5.7, and `@vitejs/plugin-react`
- Formatting: oxfmt

## Styling

This project uses **Tailwind CSS v4** through the `@tailwindcss/vite` plugin configured in `vite.config.ts`. `src/index.css` imports Tailwind with `@import 'tailwindcss';`. Use Tailwind utility classes directly in JSX and put global CSS or Tailwind v4 theme customization in `src/index.css`. This scaffold does not need a Tailwind config file or PostCSS config.

`src/main.tsx` imports `src/index.css`, so global font wiring belongs in `src/index.css`. Keep CSS `@import` statements first, then add any `@font-face` rules and font-family defaults there.
