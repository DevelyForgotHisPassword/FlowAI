import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  server: {
    fs: {
      deny: [
        ".dev.vars*",
        "**/.dev.vars*",
        "**/.wrangler/**",
        "**/.env*",
        "**/.git/**",
        "**/*.{crt,pem}",
      ],
    },
  },
  plugins: [react(), tailwind()],
});
