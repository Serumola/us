import { NextRequest, NextResponse } from "next/server";
import { getLeaderboard } from "@/lib/github";
import { checkRateLimit } from "@/lib/ratelimit";

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
          ?? req.headers.get("x-real-ip")
          ?? "unknown";

  const { allowed, remaining, resetAt } = checkRateLimit(ip);
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a minute." },
      { status: 429, headers: {
          "Retry-After": "60",
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": String(Math.ceil(resetAt / 1000)),
      }}
    );
  }

  const org       = process.env.GITHUB_OWNER      ?? "";
  const repo      = process.env.GITHUB_REPO       ?? "";
  const usernames = (process.env.TRACKED_USERNAMES ?? "")
    .split(",").map(u => u.trim()).filter(Boolean);

  try {
    const data = await getLeaderboard(org, repo, usernames);
    return NextResponse.json(data, {
      headers: {
        "X-RateLimit-Remaining": String(remaining),
        "X-RateLimit-Reset":     String(Math.ceil(resetAt / 1000)),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
