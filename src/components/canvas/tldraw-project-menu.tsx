"use client"

import { useRouter } from "next/navigation"
import { TLDOCUMENT_ID, useEditor, useValue } from "tldraw"

import { useCanvasProjectContext } from "./canvas-project-context"
import { projectNameFromMeta, withProjectName } from "@/lib/canvas/project-metadata"
import { CanvasProjectHeader } from "./canvas-project-header"

function displayCanvasName(name: string): string {
  const match = /^Page\s+(\d+)$/i.exec(name.trim())
  return match ? `画布 ${match[1]}` : name
}

export function TldrawProjectMenu() {
  const router = useRouter()
  const editor = useEditor()
  const project = useCanvasProjectContext()
  const pages = useValue("project pages", () => editor.getPages(), [editor])
  const currentPage = useValue("current project page", () => editor.getCurrentPage(), [editor])
  const projectName = useValue("project name", () => {
    const document = editor.store.get(TLDOCUMENT_ID)
    return projectNameFromMeta(document?.meta)
  }, [editor])
  const canvases = pages.map((page) => displayCanvasName(page.name))
  const canvasName = displayCanvasName(currentPage.name)

  return (
    <CanvasProjectHeader
      projectName={projectName}
      canvasName={canvasName}
      canvases={canvases}
      onProjectNameChange={(value) => {
        editor.store.update(TLDOCUMENT_ID, (record) => ({
          ...record,
          meta: withProjectName(record.meta as Record<string, unknown>, value) as typeof record.meta,
        }))
        if (project) {
          void fetch(`/api/projects/${project.projectId}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ name: value }),
          })
        }
      }}
      onCanvasChange={(name) => {
        const page = pages.find((candidate) => displayCanvasName(candidate.name) === name)
        if (page) editor.setCurrentPage(page.id)
      }}
      onAddCanvas={() => {
        const existing = new Set(canvases)
        let index = pages.length + 1
        while (existing.has(`画布 ${index}`)) index += 1
        const name = `画布 ${index}`
        editor.createPage({ name })
        const created = editor.getPages().find((page) => page.name === name)
        if (created) editor.setCurrentPage(created.id)
      }}
      onBackHome={() => router.push("/")}
      onAllProjects={() => router.push("/")}
      onCreateProject={() => {
        void fetch("/api/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        }).then(async (response) => {
          if (!response.ok) return
          const created = await response.json() as { id?: string }
          if (created.id) router.push(`/projects/${created.id}`)
        })
      }}
    />
  )
}
