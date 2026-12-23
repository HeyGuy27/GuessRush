// ESLint flat config. Deliberately lenient: this is a no-build vanilla
// project, so lint guards against real bugs (undefined names, duplicate
// keys, unreachable code) without forcing a style rewrite. Warnings are
// reported but do not fail CI; errors do.
export default [
  {
    ignores: ["node_modules/**", "docs/**", "test-results/**", "playwright-report/**"],
  },
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        window: "readonly",
        document: "readonly",
        localStorage: "readonly",
        sessionStorage: "readonly",
        navigator: "readonly",
        console: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        requestAnimationFrame: "readonly",
        cancelAnimationFrame: "readonly",
        alert: "readonly",
        confirm: "readonly",
        prompt: "readonly",
        fetch: "readonly",
        URL: "readonly",
        URLSearchParams: "readonly",
        Blob: "readonly",
        Audio: "readonly",
        Image: "readonly",
        Event: "readonly",
        CustomEvent: "readonly",
        MutationObserver: "readonly",
        IntersectionObserver: "readonly",
        getComputedStyle: "readonly",
        matchMedia: "readonly",
        confetti: "readonly", // canvas-confetti CDN global
        structuredClone: "readonly",
      },
    },
    rules: {
      "no-undef": "error",
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-duplicate-case": "error",
      "no-unreachable": "error",
      "no-constant-condition": ["error", { checkLoops: false }],
      "no-self-assign": "error",
      "use-isnan": "error",
      "valid-typeof": "error",
      "no-unused-vars": ["warn", { args: "none", caughtErrors: "none" }],
      "no-var": "warn",
      eqeqeq: ["warn", "smart"],
    },
  },
  {
    // Node test files + tooling configs
    files: ["tests/**/*.js", "eslint.config.js", "playwright.config.js"],
    languageOptions: {
      globals: {
        process: "readonly",
        Buffer: "readonly",
        __dirname: "readonly",
      },
    },
  },
];
