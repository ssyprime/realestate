import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  // 앱은 /estatemap/ 아래에서 동작. 루트(/)는 다른 화면용으로 비워 둠
  base: "/estatemap/",
  plugins: [react()],
  build: { outDir: "../dist/estatemap", emptyOutDir: true },
  server: {
    // 로컬 개발: `npx wrangler dev -c worker/wrangler.jsonc --port 8787` 를 띄우고 프록시
    proxy: { "/estatemap/api": "http://localhost:8787", "/estatemap/data": "http://localhost:8787" },
  },
});
