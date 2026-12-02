// Frontend lint (Next 16 removed `next lint`; this is the flat config its ESLint guide gives,
// node_modules/next/dist/docs/01-app/03-api-reference/05-config/03-eslint.md).
// The root eslint.config.js ignores frontend/**, so this file is the only lint for the Next app.
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // CommonJS files (next.config.js) load their modules with require(); the root
    // eslint.config.js makes the same exception for its .js files.
    files: ["**/*.{js,cjs}"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  globalIgnores([
    // Default ignores of eslint-config-next, restated as the guide does.
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Installed packages and Playwright output.
    "node_modules/**",
    "test-results/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
