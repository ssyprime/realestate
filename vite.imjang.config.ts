import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 재개발 임장 섹션: https://realestate.ssyworks.com/imjang/
export default defineConfig({
  root: "imjang",
  base: "/imjang/",
  plugins: [react()],
  build: { outDir: "../dist/imjang", emptyOutDir: true },
  server: { port: 5175, proxy: { "/imjang/api": "http://localhost:8787" } },
});
