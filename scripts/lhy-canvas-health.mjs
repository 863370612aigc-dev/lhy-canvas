import { pathToFileURL } from "node:url"

const APP_MARKER = "LHY Canvas"
const NEXT_SCRIPT_PREFIX = "/_next/static/chunks/"

export function extractRequiredCanvasScripts(html, baseUrl) {
  const base = new URL(baseUrl)
  const scripts = []
  const seen = new Set()
  const pattern = /<script\b[^>]*\bsrc\s*=\s*(["'])(.*?)\1/giu
  for (const match of html.matchAll(pattern)) {
    let scriptUrl
    try {
      scriptUrl = new URL(match[2], base)
    } catch {
      continue
    }
    if (scriptUrl.origin !== base.origin || !scriptUrl.pathname.startsWith(NEXT_SCRIPT_PREFIX)) {
      continue
    }
    const normalized = scriptUrl.href
    if (seen.has(normalized)) continue
    seen.add(normalized)
    scripts.push(normalized)
  }
  return scripts
}

export async function checkLhyCanvasEndpoint({
  url,
  fetchImpl = globalThis.fetch,
  timeoutMs = 4_000,
}) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const page = await fetchImpl(url, {
      cache: "no-store",
      redirect: "follow",
      signal: controller.signal,
    })
    if (!page.ok) return { healthy: false, reason: `page-http-${page.status}` }
    const html = await page.text()
    if (!html.includes(APP_MARKER)) {
      return { healthy: false, reason: "missing-app-marker" }
    }
    const scripts = extractRequiredCanvasScripts(html, url)
    if (scripts.length === 0) {
      return { healthy: false, reason: "missing-boot-scripts" }
    }

    for (const scriptUrl of scripts) {
      const script = await fetchImpl(scriptUrl, {
        cache: "no-store",
        redirect: "follow",
        signal: controller.signal,
      })
      if (!script.ok) {
        return {
          healthy: false,
          reason: `script-http-${script.status}`,
          failedScript: scriptUrl,
          scriptCount: scripts.length,
        }
      }
      const contentType = script.headers.get("content-type") ?? ""
      if (!contentType.toLowerCase().includes("javascript")) {
        return {
          healthy: false,
          reason: "script-content-type",
          failedScript: scriptUrl,
          scriptCount: scripts.length,
        }
      }
    }

    return { healthy: true, reason: "ready", scriptCount: scripts.length }
  } catch (error) {
    return {
      healthy: false,
      reason: error instanceof Error && error.name === "AbortError" ? "timeout" : "request-failed",
    }
  } finally {
    clearTimeout(timeout)
  }
}

async function main() {
  const args = process.argv.slice(2)
  const urlIndex = args.indexOf("--url")
  const url = urlIndex >= 0 ? args[urlIndex + 1] : "http://localhost:3001/"
  const quiet = args.includes("--quiet")
  const result = await checkLhyCanvasEndpoint({ url })
  if (!quiet) process.stdout.write(`${JSON.stringify(result)}\n`)
  process.exitCode = result.healthy ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
