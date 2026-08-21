import type { VideoGenerationProvider, VideoGenerationRequest } from "@/lib/video-generation/types"

import { arkSeedanceProvider } from "./ark-seedance"
import { minimaxVideoProvider } from "./minimax"
import { klingVideoProvider, unavailableVideoProvider } from "./unavailable"
import { vertexVeoProvider } from "./vertex-veo"
import { wanVideoProvider } from "./wan"

export const videoGenerationProviders: VideoGenerationProvider[] = [
  vertexVeoProvider,
  arkSeedanceProvider,
  minimaxVideoProvider,
  wanVideoProvider,
  klingVideoProvider,
  unavailableVideoProvider,
]

export function resolveVideoGenerationProvider(request: VideoGenerationRequest) {
  if (request.provider) {
    const provider = videoGenerationProviders.find((candidate) => candidate.id === request.provider)
    return provider?.canHandle(request) ? provider : unavailableVideoProvider
  }

  return videoGenerationProviders.find((provider) => provider.canHandle(request)) ?? unavailableVideoProvider
}
