import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  base: command === "build" ? "/text2vid/" : "/",
  server: {
    port: 5173,
    strictPort: true,
  },
}));
