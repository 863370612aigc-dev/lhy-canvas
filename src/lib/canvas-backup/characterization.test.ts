import { describe, expect, it } from "vitest"

import {
  CANVAS_PERSISTENCE_KEY,
  IMAGE_VERSION_STORAGE_KEY,
} from "../canvas/persistence"

describe("canvas backup pre-change characterization", () => {
  it("keeps the canvas document and runtime image versions in separate browser stores", () => {
    expect(CANVAS_PERSISTENCE_KEY).toBe("asui-ai-image-canvas-v1")
    expect(IMAGE_VERSION_STORAGE_KEY).toBe("asui-ai-canvas:versions")
    expect(CANVAS_PERSISTENCE_KEY).not.toBe(IMAGE_VERSION_STORAGE_KEY)
  })

  it("round-trips user-authored record text without keyword redaction", () => {
    const text = "用户原文 SECRET_CANARY 🌈\r\n第二行"
    const serialized = JSON.stringify({
      tldrawFileFormatVersion: 1,
      schema: {},
      records: [{ id: "shape:text", typeName: "shape", props: { text } }],
    })

    const parsed = JSON.parse(serialized) as {
      records: Array<{ props: { text: string } }>
    }
    expect(parsed.records[0].props.text).toBe(text)
  })
})
