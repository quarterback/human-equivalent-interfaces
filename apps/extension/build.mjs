import { build } from "esbuild";
import Ajv from "ajv/dist/2020.js";
import standalone from "ajv/dist/standalone/index.js";
import { mappingSchema } from "@accessiblemcp/contracts";
import { cpSync, rmSync, readFileSync, readdirSync } from "node:fs";

// MV3 forbids runtime compilation. Generate the same schema validator at build time.
const ajv = new Ajv({ allErrors: true, formats: { uri: true }, code: { source: true } });
const code = standalone(ajv, ajv.compile(mappingSchema));
rmSync("dist", { recursive: true, force: true });
cpSync("static", "dist", { recursive: true });
await build({
  entryPoints: ["src/panel.ts", "src/worker.ts"],
  bundle: true,
  define: {
    examples: JSON.stringify(
      Object.fromEntries(
        readdirSync("../../cases")
          .filter((id) => /^AD-[0-9]{3}$/.test(id))
          .map((id) => [id, JSON.parse(readFileSync("../../cases/" + id + "/mapping.json"))]),
      ),
    ),
  },
  target: "chrome120",
  outdir: "dist",
  platform: "browser",
  plugins: [
    {
      name: "mapping-schema",
      setup(ctx) {
        ctx.onResolve({ filter: /^mapping-validator$/ }, () => ({ path: "mapping", namespace: "schema" }));
        ctx.onLoad({ filter: /.*/, namespace: "schema" }, () => ({
          contents: code,
          resolveDir: process.cwd(),
        }));
      },
    },
  ],
});
