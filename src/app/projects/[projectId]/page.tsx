import { notFound } from "next/navigation"

import { AiCanvas } from "@/components/canvas/ai-canvas"
import { touchProject } from "@/lib/server/project-registry"

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>
}) {
  const id = (await params).projectId
  const project = await touchProject(id).catch(() => undefined)
  if (!project) notFound()
  return <AiCanvas projectId={project.id} persistenceKey={project.persistenceKey} />
}
