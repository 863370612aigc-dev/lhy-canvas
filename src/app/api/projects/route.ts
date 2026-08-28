import { NextResponse } from "next/server"
import { z } from "zod"

import { createProject, listProjects } from "@/lib/server/project-registry"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"

const createSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
}).strict()

export async function GET() {
  try {
    return NextResponse.json(await listProjects())
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "无法读取项目列表" }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected
  const parsed = createSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "项目名称不正确" }, { status: 400 })
  try {
    return NextResponse.json(await createProject(parsed.data.name), { status: 201 })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "创建项目失败" }, { status: 500 })
  }
}
