import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

/**
 * Swap the four modules that need a real machine underneath them: the Raycast
 * runtime, the macOS activity probes, Notification Center, and the window the
 * engine opens when an interval ends. Everything else
 * under src/ is the code that ships.
 */
const stubs = {
  name: "pomostack-test-stubs",
  setup(builder) {
    builder.onResolve({ filter: /^@raycast\/api$/ }, () => ({
      path: path.join(here, "stubs/raycast-api.ts"),
    }));
    builder.onResolve({ filter: /(^|\/)activity$/ }, (args) =>
      args.importer.includes(path.join("src", "lib")) ? { path: path.join(here, "stubs/activity.ts") } : null,
    );
    builder.onResolve({ filter: /(^|\/)notify$/ }, (args) =>
      args.importer.includes(path.join("src", "lib")) ? { path: path.join(here, "stubs/notify.ts") } : null,
    );
    builder.onResolve({ filter: /(^|\/)prompt$/ }, (args) =>
      args.importer.includes(path.join("src", "lib")) ? { path: path.join(here, "stubs/prompt.ts") } : null,
    );
  },
};

const outdir = path.join(root, "node_modules/.cache");
mkdirSync(outdir, { recursive: true });
const outfile = path.join(outdir, "pomostack-tests.cjs");

await build({
  entryPoints: [path.join(here, "engine.test.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile,
  plugins: [stubs],
  logLevel: "warning",
});

await import(pathToFileURL(outfile).href);
