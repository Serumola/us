import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/ratelimit";

export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not available in production" }, { status: 403 });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const { allowed } = checkRateLimit(ip);
  if (!allowed) return NextResponse.json({ error: "Rate limited" }, { status: 429 });

  const token = process.env.GITHUB_TOKEN      ?? "";
  const org   = process.env.GITHUB_OWNER      ?? "";
  const repo  = process.env.GITHUB_REPO       ?? "";

  const envCheck = {
    GITHUB_TOKEN:  token ? `✅ set (${token.slice(0,8)}...)` : "❌ MISSING",
    GITHUB_OWNER:  org   ? `✅ "${org}"`                     : "❌ MISSING",
    GITHUB_REPO:   repo  ? `✅ "${repo}"`                    : "⚠️ empty (scans all org repos)",
  };

  if (!org) return NextResponse.json({ envCheck, error: "GITHUB_OWNER not set in .env.local" });

  const headers: HeadersInit = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  try {
    // Is it an org or personal account?
    const orgRes  = await fetch(`https://api.github.com/orgs/${org}`, { headers });
    const isOrg   = orgRes.ok;
    const orgData = isOrg ? await orgRes.json() : null;

    // Members
    let members: { login: string }[] = [];
    if (isOrg) {
      const mRes = await fetch(`https://api.github.com/orgs/${org}/members?per_page=100`, { headers });
      members = mRes.ok ? await mRes.json() : [];
    } else {
      const uRes = await fetch(`https://api.github.com/users/${org}`, { headers });
      const u    = uRes.ok ? await uRes.json() : null;
      if (u) members = [{ login: u.login }];
    }

    // Repos
    const rUrl  = isOrg
      ? `https://api.github.com/orgs/${org}/repos?per_page=100&sort=pushed`
      : `https://api.github.com/users/${org}/repos?per_page=100&sort=pushed`;
    const rRes  = await fetch(rUrl, { headers });
    const repos = rRes.ok ? await rRes.json() : [];

    // Rate limit
    const rlRes  = await fetch("https://api.github.com/rate_limit", { headers });
    const rlData = await rlRes.json();

    return NextResponse.json({
      envCheck,
      account_type:  isOrg ? "✅ GitHub Organisation" : "👤 Personal account",
      org_name:      orgData?.name ?? org,
      members_count: members.length,
      members:       members.map((m: { login: string }) => m.login),
      repos_count:   Array.isArray(repos) ? repos.length : 0,
      repos:         Array.isArray(repos)
        ? repos.map((r: { name: string; pushed_at: string; fork: boolean; private: boolean }) => ({
            name: r.name, pushed_at: r.pushed_at, fork: r.fork, private: r.private,
          }))
        : [],
      rate_limit: {
        remaining: rlData.rate?.remaining,
        limit:     rlData.rate?.limit,
        resets_at: new Date((rlData.rate?.reset ?? 0) * 1000).toISOString(),
      },
      next_steps: isOrg
        ? members.length === 0
          ? "⚠️ No members found. Make sure your token has the 'read:org' scope."
          : `✅ Ready. ${members.length} members and ${Array.isArray(repos) ? repos.length : 0} repos found.`
        : "👤 Personal account. For org tracking, set GITHUB_OWNER to your org name.",
    });
  } catch (e) {
    return NextResponse.json({ envCheck, error: String(e) }, { status: 500 });
  }
}
