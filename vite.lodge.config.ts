import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 숙박 투자 분석 섹션: https://realestate.ssyworks.com/lodgelab/
export default defineConfig({
  root: "lodge",
  base: "/lodgelab/",
  plugins: [react()],
  build: { outDir: "../dist/lodgelab", emptyOutDir: true },
  server: { port: 5174, proxy: { "/lodgelab/api": "http://localhost:8787" } },
});
