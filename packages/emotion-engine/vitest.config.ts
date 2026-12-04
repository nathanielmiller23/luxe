import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // `.harness/` holds generated bundles and scratch copies (gitignored). Never test it.
    exclude: [...configDefaults.exclude, ".harness/**"],
  },
});
