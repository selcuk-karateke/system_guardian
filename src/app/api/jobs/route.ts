import { NextResponse } from "next/server";
import { hasActiveJobs, listJobs } from "@/lib/jobs/store";
import { requireApiSession } from "@/lib/auth/require-role";

/** Dashboard poll — session + role checked in the handler. */
export async function GET() {
  const gate = await requireApiSession();
  if (!gate.ok) return gate.response;

  const jobs = listJobs();
  return NextResponse.json({
    ok: true,
    active: hasActiveJobs(),
    jobs,
  });
}
