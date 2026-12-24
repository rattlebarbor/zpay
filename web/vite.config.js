import { defineConfig } from "vite";
// The demo imports the wallet's real limit code from ../agent.
export default defineConfig({ base: "./", server: { port: 5173, strictPort: true, fs: { allow: [".."] } }, build: { chunkSizeWarningLimit: 700 } });
