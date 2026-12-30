// Builds the Foundry VTT module: npm run build:foundry
import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { FOUNDRY_IMPORT_MACRO } from "../src/rules/foundry-export.js";

const here = (file) => fileURLToPath(new URL(file, import.meta.url));

// The module runs the same import steps as the macro on the website. The macro first asks for the
// export text; the module already has the data, so everything up to the format check is left out.
const START = "if (data?.format !==";
const importer = () => ({
  name: "foundry-importer",
  resolveId: (id) => (id === "virtual:foundry-importer" ? "\0foundry-importer" : null),
  load(id) {
    if (id !== "\0foundry-importer") return null;
    const start = FOUNDRY_IMPORT_MACRO.indexOf(START);
    if (start < 0) throw new Error("The import macro changed: its format check was not found.");
    return `export default async function importCharacter(data) {\n${FOUNDRY_IMPORT_MACRO.slice(start)}\nreturn { actor, problems };\n}`;
  },
});

export default defineConfig({
  root: here("."),
  publicDir: false,
  plugins: [
    react(),
    importer(),
    {
      name: "module-files",
      closeBundle() {
        for (const f of ["module.json", "README.md", "LICENSE"]) copyFileSync(here(f), here(`../dist-foundry/${f}`));
      },
    },
  ],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: here("../dist-foundry"),
    emptyOutDir: true,
    lib: { entry: here("src/main.jsx"), formats: ["es"], fileName: () => "swse-saga-builder.js" },
  },
});
