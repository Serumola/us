import { NextRequest, NextResponse } from "next/server";
import { getRepoSummaries } from "@/lib/github";
import { checkRateLimit } from "@/lib/ratelimit";

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const { allowed, remaining, resetAt } = checkRateLimit(ip);

  if (!allowed) {
    return NextResponse.json(
      { error: "Too many requests. Try again in a minute." },
      { status: 429, headers: { "Retry-After": "60", "X-RateLimit-Remaining": "0" } }
    );
  }

  const owner = process.env.GITHUB_OWNER ?? "";
  if (!owner) return NextResponse.json({ error: "GITHUB_OWNER not set" }, { status: 400 });

  try {
    const data = await getRepoSummaries(owner);
    return NextResponse.json(data, {
      headers: { "X-RateLimit-Remaining": String(remaining), "X-RateLimit-Reset": String(Math.ceil(resetAt / 1000)) },
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}
