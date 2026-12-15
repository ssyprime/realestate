import { defineConfig } from "vitest/config";

// vite.config.ts 는 root 가 web/ 이라 테스트는 저장소 전체에서 찾도록 따로 둔다
export default defineConfig({
  test: { root: ".", include: ["src/**/*.test.ts", "batch/**/*.test.ts", "web/**/*.test.tsx"] },
});
