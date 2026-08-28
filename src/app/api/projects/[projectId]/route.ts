import { NextResponse } from "next/server"
import { z } from "zod"

import { getProject, updateProject } from "@/lib/server/project-registry"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"

const renameSchema = z.object({ name: z.string().trim().min(1).max(120) }).strict()
type RouteContext = { params: Promise<{ projectId: string }> }

async function projectId(context: RouteContext) {
  return (await context.params).projectId
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const project = await getProject(await projectId(context))
    return project
      ? NextResponse.json(project)
      : NextResponse.json({ error: "项目不存在" }, { status: 404 })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "项目 id 不正确" }, { status: 400 })
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected
  const parsed = renameSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "项目名称不正确" }, { status: 400 })
  try {
    const project = await updateProject(await projectId(context), parsed.data.name)
    return project
      ? NextResponse.json(project)
      : NextResponse.json({ error: "项目不存在" }, { status: 404 })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "项目更新失败" }, { status: 400 })
  }
}
