import { fileURLToPath } from "node:url"

import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    coverage: {
      provider: "v8",
      // Components are exercised through their own tests; the numbers that
      // mean something here are the rules and the routes, so the thresholds
      // measure those rather than being diluted by JSX.
      include: ["src/lib/**", "src/app/api/**"],
      reporter: ["text-summary"],
      // A floor, not a target: set just under where the suite actually sits so
      // it catches a real slide without failing on noise. Raise it when the
      // real number moves up, never lower it to make a red run pass.
      thresholds: {
        statements: 82,
        branches: 74,
        functions: 88,
        lines: 85,
      },
    },
  },
})
