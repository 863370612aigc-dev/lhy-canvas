import type { ImageVersion } from "./types"
import { persistImageVersionToWorkspace } from "./workspace"

function isLiveSvgDataUrl(src: string) {
  return /^data:image\/svg\+xml(?:[;,])/i.test(src)
}

export async function persistImageVersion(version: ImageVersion) {
  if (isLiveSvgDataUrl(version.src)) return version

  const response = await fetch("/api/canvas-assets", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ version }),
  })
  const payload = (await response.json().catch(() => ({}))) as {
    version?: ImageVersion
    error?: string
  }
  if (!response.ok || !payload.version) {
    throw new Error(payload.error ?? "图片资产保存失败")
  }
  void persistImageVersionToWorkspace(payload.version).catch(() => undefined)
  return payload.version
}
