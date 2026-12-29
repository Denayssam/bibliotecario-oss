// ESLint (flat config). `npm run lint` debe salir en cero: lo exige el CI (.github/workflows/ci.yml).
import js from '@eslint/js';
import globals from 'globals';

const unused = ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }];

export default [
  { ignores: ['node_modules/**', 'worker/node_modules/**', '.firebase/**', '.wrangler/**', 'worker/.wrangler/**', 'out/**', 'docs/**'] },
  js.configs.recommended,
  { rules: { 'no-unused-vars': unused } },
  // Web: módulos del navegador, sin build.
  { files: ['public/**/*.js'], languageOptions: { sourceType: 'module', globals: { ...globals.browser, gsap: 'readonly' } } },
  // Service worker.
  { files: ['public/sw.js'], languageOptions: { globals: { ...globals.serviceworker } } },
  // Herramientas, pruebas y configuración: Node.
  { files: ['.claude/**/*.mjs', 'tools/**/*.mjs', 'tests/**/*.mjs', 'worker/test/**/*.mjs', 'eslint.config.js'], languageOptions: { sourceType: 'module', globals: { ...globals.node } } },
  // Pruebas en Chrome: lo que va dentro de page.evaluate corre en el navegador.
  { files: ['tests/e2e/**/*.mjs'], languageOptions: { globals: { ...globals.browser } } },
  // Worker de Cloudflare: APIs web estándar más algunas de Node en pruebas.
  { files: ['worker/src/**/*.js'], languageOptions: { sourceType: 'module', globals: { ...globals.serviceworker, ...globals.node } } },
];
