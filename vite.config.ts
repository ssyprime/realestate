import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: {
    // 로컬 개발: `npx wrangler dev -c worker/wrangler.jsonc --port 8787` 를 띄우고 프록시
    proxy: { "/api": "http://localhost:8787", "/data": "http://localhost:8787" },
  },
});
