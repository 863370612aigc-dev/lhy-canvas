import { segmentCanvasAgentText } from "@/lib/canvas-agent/cjk-phrase-segmentation"

export function CjkPhraseText({ text }: { readonly text: string }) {
  return segmentCanvasAgentText(text).map((segment, index) =>
    segment.atomic ? (
      <span className="cjk-phrase" key={`${index}-${segment.text}`}>{segment.text}</span>
    ) : segment.text
  )
}
