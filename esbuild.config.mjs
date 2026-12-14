import esbuild from "esbuild";
import process from "process";
import fs from "fs";
import { builtinModules } from "node:module";

const prod = process.argv[2] === "production";

/** Copies the files Obsidian needs beside the bundled plugin entry point. */
function copyAssets() {
  if (!fs.existsSync("dist")) {
    fs.mkdirSync("dist", { recursive: true });
  }
  if (fs.existsSync("manifest.json")) {
    fs.copyFileSync("manifest.json", "dist/manifest.json");
  }
  if (fs.existsSync("styles.css")) {
    fs.copyFileSync("styles.css", "dist/styles.css");
  }
}

const copyPlugin = {
  name: "copy-assets",
  setup(build) {
    build.onEnd(() => {
      copyAssets();
    });
  },
};

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,

  external: [
    "obsidian",
    "electron",

    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",

    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",

    ...builtinModules,
  ],

  format: "cjs",
  target: "es2021",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  outfile: "dist/main.js",
  minify: prod,
  keepNames: true,
  plugins: [copyPlugin],
});

if (prod) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
