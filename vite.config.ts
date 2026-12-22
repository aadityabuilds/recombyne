import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxyHost = !env.SERVER_HOST || env.SERVER_HOST === "0.0.0.0" ? "127.0.0.1" : env.SERVER_HOST;
  const serverPort = env.SERVER_PORT || "3001";

  return {
    plugins: [react()],
    optimizeDeps: {
      esbuildOptions: {
        loader: {
          ".js": "jsx",
        },
      },
    },
    define: {
      "process.env.NODE_ENV": JSON.stringify(mode),
      "process.env.REACT_APP_NCBI_EMAIL": JSON.stringify(env.REACT_APP_NCBI_EMAIL || ""),
      "process.env.REACT_APP_NCBI_TOOL_NAME": JSON.stringify(env.REACT_APP_NCBI_TOOL_NAME || ""),
    },
    server: {
      host: "127.0.0.1",
      port: 3000,
      proxy: {
        "/api": {
          target: `http://${proxyHost}:${serverPort}`,
          changeOrigin: true,
        },
      },
    },
    resolve: {
      alias: {
        src: path.resolve(__dirname, "./src"),
      },
    },
  };
});
