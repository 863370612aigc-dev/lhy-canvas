import { readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { build, normalizePath } from "vite"

// Keep the shareable example self-contained while using the production planners.
// Run from the repository root with Node after changing any of the four modules.
const htmlFile = new URL("./storyboard-retry.html", import.meta.url)
const entry = normalizePath(fileURLToPath(new URL("./storyboard-demo-entry.ts", import.meta.url)))
const results = await build({
  configFile: false,
  publicDir: false,
  logLevel: "error",
  plugins: [{
    name: "storyboard-demo-entry",
    resolveId(id) { if (id === entry) return entry },
    load(id) {
      if (id !== entry) return
      return `
        export { buildStoryboardShotPrompt, createStoryboardShotsFromText } from "../src/lib/canvas/storyboard"
        export { storyboardNodeLabel } from "../src/lib/canvas/storyboard-expansion-rules"
        export { planStoryboardImageExpansion } from "../src/lib/canvas/storyboard-image-plan"
        export { planStoryboardVideoExpansion } from "../src/lib/canvas/storyboard-video-plan"
      `
    },
  }],
  build: {
    write: false,
    target: "es2020",
    minify: false,
    lib: { entry, formats: ["iife"], name: "Planner" },
  },
})
const [{ output }] = Array.isArray(results) ? results : [results]
if (output.length !== 1 || output[0].type !== "chunk") throw new Error("Expected one inline script")
const source = await readFile(htmlFile, "utf8")
const start = '<script id="planner">'
const end = '</script>'
const from = source.indexOf(start)
const to = source.indexOf(end, from)
if (from < 0 || to < 0 || /<\/script/i.test(output[0].code)) throw new Error("Invalid inline script boundary")
const code = output[0].code.trimEnd().replaceAll("\r\n", "\n")
const updated = source.slice(0, from + start.length) + "\n" + code + "\n" + source.slice(to)
if (process.argv.includes("--check")) {
  if (updated.replaceAll("\r\n", "\n") !== source.replaceAll("\r\n", "\n")) {
    throw new Error("Rebuild with node examples/sync-storyboard-demo.mjs")
  }
} else if (updated !== source) {
  await writeFile(htmlFile, updated)
}
