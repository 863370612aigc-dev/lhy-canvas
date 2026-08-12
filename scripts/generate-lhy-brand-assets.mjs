import path from "node:path"
import { fileURLToPath } from "node:url"

import sharp from "sharp"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const sourceLogo = path.join(projectRoot, "public", "brand", "logo-source.svg")
const badgeTarget = path.join(projectRoot, "public", "brand", "logo-badge.png")
const appIconTarget = path.join(projectRoot, "src", "app", "icon.png")

const badgeBackground = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <rect width="512" height="512" rx="136" fill="#a3fe44"/>
  </svg>
`)

async function main() {
  const renderedMark = await sharp(sourceLogo, { density: 192 })
    .resize(348, 348, { fit: "contain" })
    .png()
    .toBuffer()
  const mark = await sharp(renderedMark)
    .extract({ left: 2, top: 2, width: 344, height: 344 })
    .png()
    .toBuffer()

  await sharp(badgeBackground)
    .composite([{ input: mark, left: 84, top: 84 }])
    .png()
    .toFile(badgeTarget)

  await sharp(badgeTarget).png().toFile(appIconTarget)
  console.log(`Generated ${path.relative(projectRoot, badgeTarget)}`)
  console.log(`Generated ${path.relative(projectRoot, appIconTarget)}`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
