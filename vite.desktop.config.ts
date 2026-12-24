import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/** The page of the desktop playground (`playground/desktop`). */
export default defineConfig({
  root: "playground/desktop/ui",
  plugins: [react()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
});
