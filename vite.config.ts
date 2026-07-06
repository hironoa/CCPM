import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const repositoryRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.join(repositoryRoot, "standalone"),
  plugins: [react(), viteSingleFile()],
  resolve: {
    alias: [
      {
        find: "next/dynamic",
        replacement: path.join(repositoryRoot, "standalone/next-dynamic.tsx"),
      },
      { find: "@", replacement: repositoryRoot },
    ],
  },
  define: {
    "process.env.NEXT_PUBLIC_SHARED_FOLDER_COLLABORATION": JSON.stringify(
      "false",
    ),
  },
  build: {
    outDir: path.join(repositoryRoot, "dist"),
    emptyOutDir: true,
  },
});
