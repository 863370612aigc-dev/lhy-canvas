import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"

import { strFromU8, unzipSync } from "fflate"

function stable(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
    .join(",")}}`
}

function sha(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

const archive = new Uint8Array(await readFile(process.argv[2]))
const files = unzipSync(archive)
const manifest = JSON.parse(strFromU8(files["manifest.json"]))
const canvas = JSON.parse(strFromU8(files[manifest.canvas.path]))
const graph = JSON.parse(strFromU8(files[manifest.versions.path]))
const revision = sha(Buffer.from(`${stable(canvas)}\n${stable(graph)}`, "utf8"))
const persistedVersions = canvas.records.find((record) => record.id === "document:document")?.meta
  ?.lhyImageVersionsV1?.versions
const videos = manifest.assets
  .filter((asset) => asset.kind === "video")
  .map((asset) => ({ path: asset.path, sha256: sha(files[asset.path]), bytes: files[asset.path].length }))

process.stdout.write(
  JSON.stringify({
    revision,
    manifestRevision: manifest.revision,
    persistedVersionIds: persistedVersions?.map((version) => version.versionId),
    persistedVersionsSha256: sha(Buffer.from(stable(persistedVersions), "utf8")),
    graphVersionIds: graph.versions.map((version) => version.versionId),
    videos,
  })
)
