import { NextRequest } from "next/server";
import {
  handleJsosGet,
  handleJsosPost,
} from "@/lib/jsos/bridge";
import { jsosPathFromSegments } from "@/lib/jsos/path";

export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, ctx: RouteCtx) {
  const { path } = await ctx.params;
  return handleJsosGet(request, jsosPathFromSegments(path));
}

export async function POST(request: NextRequest, ctx: RouteCtx) {
  const { path } = await ctx.params;
  return handleJsosPost(request, jsosPathFromSegments(path));
}
