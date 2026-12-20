import { defineConfig } from "vite";

/**
 * A production build uses relative asset URLs so the same `dist` works at
 * https://<user>.github.io/<repo>/ and at a custom domain root.  VITE_BASE can
 * still override the base when an absolute path is required.
 */
export default defineConfig(({ command }) => ({
  base: command === "build" ? (process.env.VITE_BASE ?? "./") : "/",
}));
