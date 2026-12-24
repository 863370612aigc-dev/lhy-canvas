import { readFileSync } from "node:fs"
import { JSDOM } from "jsdom"
import { afterEach, beforeEach, expect, it } from "vitest"

const html = readFileSync(new URL("./storyboard-retry.html", import.meta.url), "utf8")
let page
const byId = (id) => page.window.document.getElementById(id)
const shots = (key) => [1, 2, 3].map((n) => byId("shot" + n).dataset[key])
function edit(value) {
  byId("prompt").value = value
  byId("prompt").dispatchEvent(new page.window.Event("input", { bubbles: true }))
}

beforeEach(async () => {
  // Only execute this repository's inline demo. External resources stay disabled.
  page = new JSDOM(html, { runScripts: "dangerously" })
  await new Promise((done) => page.window.addEventListener("load", done, { once: true }))
})
afterEach(() => page.window.close())

it("creates only the missing node and reuses all three on the next pass", () => {
  expect(shots("action")).toEqual(["create", "skip", "create"])
  const [one, two, three] = shots("node")
  expect(two).toBe("")
  expect(one).toBeTruthy()
  expect(three).toBeTruthy()
  edit("  Pan slowly to the lamp.  ")
  byId("retry").click()
  expect(byId("shot3").querySelector(".index").textContent).toBe("03")
  const nodes = shots("node")
  expect(shots("action")).toEqual(["update", "create", "update"])
  expect(nodes).toEqual([one, expect.stringMatching(/\S/), three])
  expect(new Set(nodes).size).toBe(3)
  expect(byId("resultPrompt").textContent).toBe("Pan slowly to the lamp.")
  byId("retry").click()
  expect(shots("action")).toEqual(["update", "update", "update"])
  expect(shots("node")).toEqual(nodes)
  expect(byId("resultPrompt").textContent).toBe("Pan slowly to the lamp.")
})

it("keeps edits across languages and returns to the first pass on reset", () => {
  const initial = byId("prompt").value
  edit("Follow the boat.")
  byId("language").click()
  expect(byId("prompt").value).toBe("Follow the boat.")
  byId("retry").click()
  byId("language").click()
  expect(byId("resultPrompt").textContent).toBe("Follow the boat.")
  byId("reset").click()
  expect(shots("action")).toEqual(["create", "skip", "create"])
  expect(shots("node")[1]).toBe("")
  expect(byId("prompt").value).toBe(initial)
})

it("renders pasted markup as literal text", () => {
  const markup = '<img id="unexpected-tag" onerror="throw 1">'
  edit(markup)
  byId("retry").click()
  expect(byId("resultPrompt").textContent).toBe(markup)
  expect(byId("unexpected-tag")).toBeNull()
})

it("falls back to the storyboard prompt after an empty edit", () => {
  const initial = byId("resultPrompt").textContent
  edit("   ")
  byId("retry").click()
  expect(initial.trim()).not.toBe("")
  expect(byId("resultPrompt").textContent).toBe(initial)
})
