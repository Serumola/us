// github.ts — Dev Pulse
// KEY FIX: Uses /users/{owner} type field to distinguish Org vs User.
// Never treats the org account itself as a human member.
// Counts ALL commits ever made: personal repos + org repos, deduplicated.

export interface MemberProfile {
  login: string;
  name: string;
  email: string;
  avatar_url: string;
  bio: string;
  profileUrl: string;
  commitCount: number;
  lastCommitDate: string;
  rank: number;
}

export interface OrgDigest {
  org: string;
  totalMembers: number;
  totalCommits: number;
  mostActiveDay: string;
  mostActiveDayCount: number;
  topContributor: string;
  dailyBreakdown: { day: string; count: number }[];
  recentActivity: {
    sha: string;
    author: string;
    avatar_url: string;
    message: string;
    date: string;
    repo: string;
  }[];
}

export type LeaderboardEntry = MemberProfile;
export type WeeklyDigest = OrgDigest;

// 1-hour cache
const TTL = 60 * 60 * 1000;
const _store = new Map<string, { v: unknown; exp: number }>();
function cGet<T>(k: string): T | null {
  const e = _store.get(k);
  return e && Date.now() < e.exp ? (e.v as T) : null;
}
function cSet(k: string, v: unknown, ttl = TTL) {
  _store.set(k, { v, exp: Date.now() + ttl });
}

function ghHeaders(): Record<string, string> {
  const tok = process.env.GITHUB_TOKEN ?? "";
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
  };
}

async function ghGet<T>(url: string): Promise<T | null> {
  const cached = cGet<T>(url);
  if (cached) return cached;
  const res = await fetch(url, { headers: ghHeaders(), cache: "no-store" });
  if (res.status === 401) throw new Error("GitHub token invalid or expired. Regenerate at github.com/settings/tokens");
  if (res.status === 403) throw new Error("Token missing scopes. Add: read:org  read:user  repo");
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${url}`);
  const data = await res.json() as T;
  cSet(url, data);
  return data;
}

async function ghGetAll<T>(firstUrl: string): Promise<T[]> {
  const key = "PAGES::" + firstUrl;
  const cached = cGet<T[]>(key);
  if (cached) return cached;
  const all: T[] = [];
  let url: string | null = firstUrl;
  let page = 0;
  while (url && page < 30) {
    const res = await fetch(url, { headers: ghHeaders(), cache: "no-store" });
    if (res.status === 401) throw new Error("GitHub token invalid or expired. Regenerate at github.com/settings/tokens");
    if (res.status === 403) throw new Error("Token missing scopes. Add: read:org  read:user  repo");
    if (res.status === 404) break;
    if (!res.ok) break;
    const data = await res.json() as T[];
    if (Array.isArray(data)) all.push(...data);
    page++;
    const link = res.headers.get("link") ?? "";
    const nxt = link.match(/<([^>]+)>;\s*rel="next"/);
    url = nxt ? nxt[1] : null;
  }
  cSet(key, all);
  return all;
}

interface GHAccount {
  login: string;
  name: string | null;
  email: string | null;
  bio: string | null;
  avatar_url: string;
  type: "User" | "Organization";
}

interface GHRepo {
  name: string;
  full_name: string;
  fork: boolean;
  pushed_at: string;
}

interface GHCommit {
  sha: string;
  commit: { author: { name: string; email: string; date: string }; message: string };
  author: { login: string; avatar_url: string } | null;
}

type Tagged = GHCommit & { repoName: string };

// STEP 1: Check if owner is an Org or User
// GitHub returns type: "User" | "Organization" on /users/{login}
async function getOwnerType(owner: string): Promise<"User" | "Organization"> {
  const acct = await ghGet<GHAccount>(`https://api.github.com/users/${owner}`);
  if (!acct) throw new Error(`GitHub account not found: "${owner}". Check GITHUB_OWNER in .env.local`);
  return acct.type;
}

// STEP 2: Fetch all HUMAN members
// If org  -> lists actual people (never the org itself)
// If user -> that one person
async function fetchMembers(owner: string, isOrg: boolean): Promise<{ login: string; avatar_url: string }[]> {
  if (isOrg) {
    const members = await ghGetAll<{ login: string; avatar_url: string }>(
      `https://api.github.com/orgs/${owner}/members?per_page=100&role=all`
    );
    if (members.length > 0) return members;
    throw new Error(
      `Org "${owner}" has 0 visible members. Your token needs the "read:org" scope.\nGo to github.com/settings/tokens, edit your token, tick "read:org", regenerate, and update .env.local.`
    );
  }
  const user = await ghGet<GHAccount>(`https://api.github.com/users/${owner}`);
  if (!user) throw new Error(`User not found: ${owner}`);
  return [{ login: user.login, avatar_url: user.avatar_url }];
}

// STEP 3: Full profile
async function fetchProfile(login: string): Promise<GHAccount> {
  const p = await ghGet<GHAccount>(`https://api.github.com/users/${login}`);
  if (!p) throw new Error(`Profile not found: ${login}`);
  return p;
}

// STEP 4a: Personal repos (non-fork)
async function fetchPersonalRepos(login: string): Promise<GHRepo[]> {
  const repos = await ghGetAll<GHRepo>(
    `https://api.github.com/users/${login}/repos?per_page=100&type=owner&sort=pushed`
  );
  return repos.filter(r => !r.fork);
}

// STEP 4b: Org repos (non-fork)
async function fetchOrgRepos(owner: string, isOrg: boolean): Promise<GHRepo[]> {
  const url = isOrg
    ? `https://api.github.com/orgs/${owner}/repos?per_page=100&type=all&sort=pushed`
    : `https://api.github.com/users/${owner}/repos?per_page=100&sort=pushed`;
  const repos = await ghGetAll<GHRepo>(url);
  return repos.filter(r => !r.fork);
}

// STEP 5: Commits in one repo by one author
async function fetchCommitsInRepo(repoFullName: string, login: string): Promise<Tagged[]> {
  try {
    const commits = await ghGetAll<GHCommit>(
      `https://api.github.com/repos/${repoFullName}/commits?author=${encodeURIComponent(login)}&per_page=100`
    );
    return commits.map(c => ({ ...c, repoName: repoFullName }));
  } catch {
    return [];
  }
}

// STEP 6: ALL commits ever — personal repos + org repos, deduplicated by SHA
async function fetchAllCommitsEver(login: string, orgRepos: GHRepo[]): Promise<Tagged[]> {
  const personal = await fetchPersonalRepos(login);
  const combined = [
    ...personal,
    ...orgRepos.filter(or => !personal.some(pr => pr.full_name === or.full_name)),
  ];

  const batches = await Promise.all(combined.map(r => fetchCommitsInRepo(r.full_name, login)));

  const seen = new Set<string>();
  const all: Tagged[] = [];
  for (const batch of batches) {
    for (const c of batch) {
      if (!seen.has(c.sha)) { seen.add(c.sha); all.push(c); }
    }
  }
  return all.sort((a, b) => b.commit.author.date.localeCompare(a.commit.author.date));
}

function resolveEmail(profile: GHAccount, commitEmail: string): string {
  if (profile.email?.trim()) return profile.email.trim();
  if (commitEmail?.trim() && !commitEmail.includes("noreply.github.com")) return commitEmail.trim();
  return "\u2014";
}

// PUBLIC API

export async function getLeaderboard(
  owner: string,
  _repo: string,
  _usernames: string[]
): Promise<MemberProfile[]> {
  if (!owner) return MOCK_LEADERBOARD;

  const ownerType = await getOwnerType(owner);
  const isOrg = ownerType === "Organization";

  const [members, orgRepos] = await Promise.all([
    fetchMembers(owner, isOrg),
    fetchOrgRepos(owner, isOrg),
  ]);

  const profiles = await Promise.all(
    members.map(async m => {
      const [profile, commits] = await Promise.all([
        fetchProfile(m.login),
        fetchAllCommitsEver(m.login, orgRepos),
      ]);
      const latest = commits[0];
      return {
        login: profile.login,
        name: profile.name ?? profile.login,
        email: resolveEmail(profile, latest?.commit.author.email ?? ""),
        avatar_url: profile.avatar_url,
        bio: profile.bio ?? "",
        profileUrl: `https://github.com/${profile.login}`,
        commitCount: commits.length,
        lastCommitDate: latest?.commit.author.date ?? new Date(0).toISOString(),
        rank: 0,
      };
    })
  );

  return profiles
    .sort((a, b) => b.commitCount - a.commitCount)
    .map((p, i) => ({ ...p, rank: i + 1 }));
}

export async function getWeeklyDigest(owner: string, _repo: string): Promise<OrgDigest> {
  if (!owner) return MOCK_DIGEST(owner);

  const ownerType = await getOwnerType(owner);
  const isOrg = ownerType === "Organization";

  const [members, orgRepos] = await Promise.all([
    fetchMembers(owner, isOrg),
    fetchOrgRepos(owner, isOrg),
  ]);

  const cutoff = Date.now() - 7 * 86400000;
  const weekly: (Tagged & { authorLogin: string })[] = [];
  const seen = new Set<string>();

  await Promise.all(
    members.map(async m => {
      const commits = await fetchAllCommitsEver(m.login, orgRepos);
      for (const c of commits) {
        if (new Date(c.commit.author.date).getTime() >= cutoff && !seen.has(c.sha)) {
          seen.add(c.sha);
          weekly.push({ ...c, authorLogin: m.login });
        }
      }
    })
  );

  const lb = await getLeaderboard(owner, "", []);
  const totalCommits = lb.reduce((s, m) => s + m.commitCount, 0);

  const daily = new Map<string, number>();
  const authors = new Map<string, number>();
  for (const c of weekly) {
    const d = c.commit.author.date.slice(0, 10);
    daily.set(d, (daily.get(d) ?? 0) + 1);
    authors.set(c.authorLogin, (authors.get(c.authorLogin) ?? 0) + 1);
  }

  let mad = "N/A", madc = 0;
  for (const [d, n] of daily) if (n > madc) { madc = n; mad = d; }

  let top = lb[0]?.login ?? "N/A", topN = 0;
  for (const [a, n] of authors) if (n > topN) { topN = n; top = a; }

  const dailyBreakdown = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10);
    return { day: d, count: daily.get(d) ?? 0 };
  });

  return {
    org: owner,
    totalMembers: members.length,
    totalCommits,
    mostActiveDay: mad,
    mostActiveDayCount: madc,
    topContributor: top,
    dailyBreakdown,
    recentActivity: weekly
      .sort((a, b) => b.commit.author.date.localeCompare(a.commit.author.date))
      .slice(0, 10)
      .map(c => ({
        sha: c.sha.slice(0, 7),
        author: c.authorLogin,
        avatar_url: c.author?.avatar_url ?? `https://github.com/${c.authorLogin}.png`,
        message: c.commit.message.split("\n")[0].slice(0, 100),
        date: c.commit.author.date,
        repo: c.repoName,
      })),
  };
}

const MOCK_LEADERBOARD: MemberProfile[] = [
  { rank: 1, login: "alice", name: "Alice Mokoena", email: "alice@example.com", avatar_url: "https://i.pravatar.cc/64?img=1", bio: "Full-stack dev", profileUrl: "https://github.com/alice", commitCount: 312, lastCommitDate: new Date().toISOString() },
  { rank: 2, login: "bob", name: "Bob Sithole", email: "bob@example.com", avatar_url: "https://i.pravatar.cc/64?img=2", bio: "Backend engineer", profileUrl: "https://github.com/bob", commitCount: 198, lastCommitDate: new Date(Date.now() - 86400000).toISOString() },
  { rank: 3, login: "carol", name: "Carol Dlamini", email: "carol@example.com", avatar_url: "https://i.pravatar.cc/64?img=3", bio: "UI designer", profileUrl: "https://github.com/carol", commitCount: 134, lastCommitDate: new Date(Date.now() - 2 * 86400000).toISOString() },
];

function MOCK_DIGEST(org: string): OrgDigest {
  const days = Array.from({ length: 7 }, (_, i) => ({
    day: new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10),
    count: [3, 9, 5, 14, 8, 6, 11][i],
  }));
  return {
    org, totalMembers: 3, totalCommits: 644,
    mostActiveDay: days[3].day, mostActiveDayCount: 14, topContributor: "alice",
    dailyBreakdown: days,
    recentActivity: [
      { sha: "abc1234", author: "alice", avatar_url: "https://i.pravatar.cc/64?img=1", message: "feat: add auth flow", date: new Date().toISOString(), repo: "alice/project" },
      { sha: "def5678", author: "bob", avatar_url: "https://i.pravatar.cc/64?img=2", message: "fix: nav overflow", date: new Date(Date.now() - 3600000).toISOString(), repo: `${org}/website` },
    ],
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// PROJECTS / REPO SUMMARIES
// ═══════════════════════════════════════════════════════════════════════════════

export interface RepoSummary {
  name:        string;
  full_name:   string;
  description: string;
  url:         string;
  language:    string | null;
  stars:       number;
  forks:       number;
  openIssues:  number;
  isPrivate:   boolean;
  pushedAt:    string;   // ISO — date of last push
  createdAt:   string;   // ISO — date repo was created
  topics:      string[];
  commitCount: number;   // total commits across all branches (default branch only via API)
  contributors: { login: string; avatar_url: string; contributions: number }[];
  license:     string | null;
}

interface _GHContributor {
  login:         string;
  avatar_url:    string;
  contributions: number;
}

interface _GHRepoDetail {
  name:              string;
  full_name:         string;
  description:       string | null;
  html_url:          string;
  language:          string | null;
  stargazers_count:  number;
  forks_count:       number;
  open_issues_count: number;
  private:           boolean;
  pushed_at:         string;
  created_at:        string;
  topics:            string[];
  fork:              boolean;
  license:           { spdx_id: string } | null;
  default_branch:    string;
}

interface _GHCommitCount {
  all:   number[];
  owner: number[];
}

async function fetchRepoCommitCount(fullName: string): Promise<number> {
  // Use the contributors stats endpoint — sums all contributions
  try {
    const stats = await ghGetAll<_GHContributor>(
      `https://api.github.com/repos/${fullName}/contributors?per_page=100&anon=false`
    );
    return stats.reduce((s, c) => s + c.contributions, 0);
  } catch {
    return 0;
  }
}

export async function getRepoSummaries(owner: string): Promise<RepoSummary[]> {
  // Determine account type
  const acct = await ghGet<{ type: string }>(`https://api.github.com/users/${owner}`);
  const isOrg = acct?.type === "Organization";

  const repoUrl = isOrg
    ? `https://api.github.com/orgs/${owner}/repos?per_page=100&type=all&sort=pushed`
    : `https://api.github.com/users/${owner}/repos?per_page=100&sort=pushed`;

  const repos = await ghGetAll<_GHRepoDetail>(repoUrl);

  // Fetch detail + contributors + commit count for each repo in parallel
  const summaries = await Promise.all(
    repos.map(async (r): Promise<RepoSummary> => {
      const [contributors, commitCount] = await Promise.all([
        ghGetAll<_GHContributor>(
          `https://api.github.com/repos/${r.full_name}/contributors?per_page=5&anon=false`
        ).catch(() => [] as _GHContributor[]),
        fetchRepoCommitCount(r.full_name),
      ]);

      return {
        name:        r.name,
        full_name:   r.full_name,
        description: r.description ?? "",
        url:         r.html_url,
        language:    r.language,
        stars:       r.stargazers_count,
        forks:       r.forks_count,
        openIssues:  r.open_issues_count,
        isPrivate:   r.private,
        pushedAt:    r.pushed_at,
        createdAt:   r.created_at,
        topics:      r.topics ?? [],
        commitCount,
        contributors: contributors.slice(0, 5).map(c => ({
          login:         c.login,
          avatar_url:    c.avatar_url,
          contributions: c.contributions,
        })),
        license:  r.license?.spdx_id ?? null,
      };
    })
  );

  // Sort by last pushed (most recently active first)
  return summaries.sort((a, b) => b.pushedAt.localeCompare(a.pushedAt));
}
