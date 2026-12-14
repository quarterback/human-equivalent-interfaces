import { build } from "esbuild";
export { queryDomScript, pageViews } from "@accessiblemcp/browser";
const result = await build({ entryPoints: ["src/page.ts"], format: "esm", write: false });
export const { pageControls, inventory, highlight } = await import(
  "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
);
