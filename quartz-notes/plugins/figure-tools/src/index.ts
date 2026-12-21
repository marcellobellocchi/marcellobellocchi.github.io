// Quartz plugin for the notes: it changes no content, it only adds client code.
// - lightbox.js and figure-tools.css (inline, every page): click an image in a
//   note to open it full screen, with zoom and pan. Some images also get an
//   interactive version, in a second tab of the same viewer.
// - widgets/ (copied to static/plugins/figure-tools/, downloaded only when an
//   interactive version is opened): one module per diagram.
// Written in TypeScript and compiled by tsc into dist/, with the same layout:
// Quartz runs `npm run build` when it installs the plugin, because dist/ is
// not in the repository. This file runs from dist/, the CSS stays at the root.
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const read = (file: string) => readFileSync(path.join(here, file), "utf8")

export default function FigureTools() {
  return {
    name: "FigureTools",
    // Quartz recognizes a transformer by its hooks: this one leaves the HTML as it is
    htmlPlugins() {
      return []
    },
    externalResources() {
      return {
        css: [{ content: read("../figure-tools.css"), inline: true }],
        js: [
          {
            script: read("lightbox.js"),
            loadTime: "afterDOMReady",
            contentType: "inline",
            moduleType: "module",
          },
        ],
        assets: [{ from: path.join(here, "widgets"), to: "figure-tools" }],
      }
    },
  }
}
