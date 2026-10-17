import tseslint from "typescript-eslint";
import js from "@eslint/js";
import globals from "globals";

export default tseslint.config(
  {
    // Build output, vendored bundles and generated assets are not source. Linting
    // minified bundles was producing ~15k phantom errors and made `npm run lint`
    // useless as a CI gate.
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.next/**",
      "**/out/**",
      "**/coverage/**",
      "**/*.min.js",
      "forher/**",
      "files (*)/**",
      "Loader/**",
      "media/**",
      "public/**",
      // The Next app is not linted yet (Next 16 removed `next lint`); it has the react-hooks and
      // @next plugins that its inline disable comments refer to.
      "frontend/**",
      "ml/**",
      "data/**",
      "docs/**",
      "src/generated/**",
      // Local helper scripts. .gitignore ignores .tools/, so CI never lints them; its workflow
      // scripts use globals (args, phase, agent, log) that the workflow harness injects.
      ".tools/**",
      // Temporary second checkouts made by coding agents (git worktrees). They hold a full copy
      // of the repository, so linting them would count every file twice. Git ignores them too.
      ".claude/worktrees/**"
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.node,
        ...globals.es2022
      }
    }
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    rules: {
      "@typescript-eslint/no-require-imports": "off"
    }
  },
  {
    // CI gates on errors. Style and gradual-typing debt stays visible as
    // warnings so a real bug is never buried under hundreds of `any` reports.
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }
      ],
      "no-useless-escape": "warn",
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "no-misleading-character-class": "warn"
    }
  }
);
