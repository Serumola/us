"use client";

import { useEffect, useState, useCallback } from "react";
import type { MemberProfile, OrgDigest, RepoSummary } from "@/lib/github";
import styles from "./page.module.css";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime()) || d.getFullYear() < 2000) return "Never";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1)  return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

const LANG_COLORS: Record<string, string> = {
  TypeScript: "#3178c6", JavaScript: "#f1e05a", Python: "#3572A5",
  Rust: "#dea584", Go: "#00ADD8", Java: "#b07219", "C++": "#f34b7d",
  C: "#555555", Ruby: "#701516", Swift: "#F05138", Kotlin: "#A97BFF",
  PHP: "#4F5D95", CSS: "#563d7c", HTML: "#e34c26", Shell: "#89e051",
  Dart: "#00B4AB", Vue: "#41b883", Svelte: "#ff3e00",
};

const PAGE_SIZE = 10;

// ─── Dashboard ────────────────────────────────────────────────────────────────

type Tab = "members" | "projects";

export default function Dashboard() {
  const [tab,         setTab]         = useState<Tab>("members");
  const [members,     setMembers]     = useState<MemberProfile[]>([]);
  const [digest,      setDigest]      = useState<OrgDigest | null>(null);
  const [repos,       setRepos]       = useState<RepoSummary[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [reposLoading,setReposLoading]= useState(false);
  const [error,       setError]       = useState<string | null>(null);
  const [search,      setSearch]      = useState("");
  const [repoSearch,  setRepoSearch]  = useState("");
  const [page,        setPage]        = useState(1);
  const [ctxMenu,     setCtxMenu]     = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [langFilter,  setLangFilter]  = useState<string>("All");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [lbRes, dgRes] = await Promise.all([
        fetch("/api/leaderboard"),
        fetch("/api/digest"),
      ]);
      const lb = await lbRes.json();
      const dg = await dgRes.json();
      if (lb.error) throw new Error(lb.error);
      if (dg.error) throw new Error(dg.error);
      setMembers(lb);
      setDigest(dg);
      setLastRefresh(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRepos = useCallback(async () => {
    if (repos.length > 0) return; // already loaded
    setReposLoading(true);
    try {
      const res = await fetch("/api/repos");
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setRepos(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load repos");
    } finally {
      setReposLoading(false);
    }
  }, [repos.length]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (tab === "projects") loadRepos();
  }, [tab, loadRepos]);

  // Members tab
  const filtered   = members.filter(m =>
    m.login.toLowerCase().includes(search.toLowerCase()) ||
    m.name.toLowerCase().includes(search.toLowerCase())  ||
    m.email.toLowerCase().includes(search.toLowerCase())
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged      = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const totalMembers  = members.length;
  const totalCommits  = members.reduce((s, m) => s + m.commitCount, 0);
  const activeMembers = members.filter(m => m.commitCount > 0).length;
  const noCommits     = members.filter(m => m.commitCount === 0).length;
  const seats         = Math.max(0, 20 - totalMembers);
  const maxCommits    = Math.max(...members.map(m => m.commitCount), 1);

  // Projects tab
  const allLangs  = ["All", ...Array.from(new Set(repos.map(r => r.language ?? "Other"))).sort()];
  const filteredRepos = repos.filter(r => {
    const matchesSearch = r.name.toLowerCase().includes(repoSearch.toLowerCase()) ||
                          r.description.toLowerCase().includes(repoSearch.toLowerCase());
    const matchesLang   = langFilter === "All" || (r.language ?? "Other") === langFilter;
    return matchesSearch && matchesLang;
  });

  function pageNums(): (number | "...")[] {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    return [1, 2, 3, 4, "...", totalPages - 1, totalPages];
  }

  const stats = [
    { n: loading ? "—" : totalMembers,                  l: "Members"      },
    { n: loading ? "—" : totalCommits.toLocaleString(), l: "Total commits" },
    { n: loading ? "—" : activeMembers,                 l: "Active"        },
    { n: loading ? "—" : noCommits,                     l: "No commits"    },
    { n: loading ? "—" : seats,                         l: "Seats left"    },
    { n: loading ? "—" : repos.length || "—",           l: "Repos"         },
  ];

  return (
    <div className={styles.shell} onClick={() => setCtxMenu(null)}>

      {/* ── Sidebar ───────────────────────────────────────────── */}
      <aside className={styles.sidebar}>
        <div className={styles.logoRow}>
          <div className={styles.logoInner}>
            <div className={styles.logoMark}>◈</div>
            <span className={styles.logoText}>Dev Pulse</span>
          </div>
          <button className={styles.iconBtn}>···</button>
        </div>

        <nav className={styles.nav}>
          {[
            { icon: "🏠", label: "Home" },
            { icon: "📁", label: "All projects" },
            { icon: "🔒", label: "Private projects" },
            { icon: "🗂",  label: "Archived projects" },
            { icon: "👤", label: "Members",  active: tab === "members",  onClick: () => setTab("members")  },
            { icon: "🚀", label: "Projects", active: tab === "projects", onClick: () => setTab("projects") },
            { icon: "📅", label: "Events" },
            { icon: "🎨", label: "Design" },
            { icon: "🔔", label: "Notifications" },
            { icon: "⚙️", label: "Settings" },
          ].map(item => (
            <a key={item.label} href="#"
              onClick={e => { e.preventDefault(); item.onClick?.(); }}
              className={styles.navItem + (item.active ? " " + styles.navActive : "")}>
              <span className={styles.navIcon}>{item.icon}</span>
              <span>{item.label}</span>
            </a>
          ))}
        </nav>

        <div className={styles.sidebarSection}>BROWSER</div>
        <nav className={styles.treeNav}>
          <div className={styles.treeRow}>
            <span className={styles.treeChev}>›</span>
            <span>📁</span><span>Projects</span>
          </div>
          <div className={styles.treeRow + " " + styles.treeRowOpen}>
            <span className={styles.treeChev + " " + styles.treeChevOpen}>›</span>
            <span>📁</span><span>Folders</span>
          </div>
          {["Olivia's files","Sophie's files","Dashboard UI","Dribbble","Websites","Mobile apps"].map(f => (
            <div key={f} className={styles.treeRow + " " + styles.treeChild}>
              <span>📄</span><span>{f}</span>
            </div>
          ))}
        </nav>

        <div className={styles.sidebarStats}>
          <div className={styles.sidebarStat}>
            <span className={styles.sidebarNum}>{loading ? "—" : totalCommits.toLocaleString()}</span>
            <span className={styles.sidebarLbl}>All-time commits</span>
          </div>
          <div className={styles.sidebarStat}>
            <span className={styles.sidebarNum}>{loading ? "—" : repos.length || "—"}</span>
            <span className={styles.sidebarLbl}>Repositories</span>
          </div>
        </div>

        <div className={styles.sidebarBottom}>
          <button className={styles.refreshBtn} onClick={load} disabled={loading}>
            <span className={loading ? styles.spin : ""}>⟳</span>
            {loading ? "Loading…" : "Refresh"}
          </button>
          <p className={styles.cacheNote}>Data cached · refreshes hourly</p>
          <button className={styles.docBtn}>📋 Documentation</button>
        </div>
      </aside>

      {/* ── Main ──────────────────────────────────────────────── */}
      <main className={styles.main}>

        {/* Top bar */}
        <div className={styles.topBar}>
          <div>
            <h1 className={styles.pageTitle}>
              {tab === "members" ? "Members" : "Projects"}
              {digest && <span className={styles.orgTag}>{digest.org}</span>}
            </h1>
            {lastRefresh && !loading && (
              <p className={styles.pageSub}>
                {tab === "members"
                  ? `${totalMembers} members · ${totalCommits.toLocaleString()} commits · updated ${timeAgo(lastRefresh.toISOString())}`
                  : `${repos.length} repositories · updated ${timeAgo(lastRefresh.toISOString())}`
                }
              </p>
            )}
          </div>
          <div className={styles.topRight}>
            {tab === "members"
              ? <><button className={styles.btn}>+ Invite members</button><button className={styles.btn}>⬇ Export CSV</button></>
              : <><button className={styles.btn} onClick={() => { setRepos([]); loadRepos(); }}>⟳ Refresh repos</button><button className={styles.btn}>+ New repo</button></>
            }
            <img src="https://github.com/ghost.png" alt="avatar" className={styles.avatar}
              onError={e => { (e.target as HTMLImageElement).src = "https://github.com/ghost.png"; }} />
          </div>
        </div>

        {/* Tab bar */}
        <div className={styles.tabBar}>
          <button className={styles.tabBtn + (tab === "members"  ? " " + styles.tabActive : "")} onClick={() => setTab("members")}>
            👤 Members {!loading && <span className={styles.tabCount}>{totalMembers}</span>}
          </button>
          <button className={styles.tabBtn + (tab === "projects" ? " " + styles.tabActive : "")} onClick={() => { setTab("projects"); }}>
            🚀 Projects {repos.length > 0 && <span className={styles.tabCount}>{repos.length}</span>}
          </button>
        </div>

        {/* Error banner */}
        {error && (
          <div className={styles.errBanner}>
            <div className={styles.errTitle}>⚠ Error loading data</div>
            <div className={styles.errMsg}>{error}</div>
            <div className={styles.errSteps}>
              <strong>Common fixes:</strong>
              <div className={styles.errStep}>1. Check <code>GITHUB_TOKEN</code> and <code>GITHUB_OWNER</code> in <code>.env.local</code></div>
              <div className={styles.errStep}>2. Token needs scopes: <code>read:org</code> · <code>read:user</code> · <code>repo</code></div>
              <div className={styles.errStep}>3. Visit <a href="/api/debug" target="_blank" className={styles.errLink}>/api/debug</a> for diagnostics</div>
            </div>
          </div>
        )}

        {/* Zero-members diagnostic */}
        {!loading && !error && members.length === 0 && tab === "members" && (
          <div className={styles.warnBanner}>
            <div className={styles.warnTitle}>🔍 No members found — here{"'"}s why this happens</div>
            <div className={styles.warnGrid}>
              <div className={styles.warnCard}>
                <div className={styles.warnCardTitle}>1. GITHUB_OWNER is not set</div>
                <div className={styles.warnCardBody}>Open <code>.env.local</code> and set <code>GITHUB_OWNER</code> to your org name, then restart the dev server.</div>
              </div>
              <div className={styles.warnCard}>
                <div className={styles.warnCardTitle}>2. Token missing <code>read:org</code> scope</div>
                <div className={styles.warnCardBody}>Go to <strong>github.com/settings/tokens</strong>, edit your token, tick <code>read:org</code> and regenerate it.</div>
              </div>
              <div className={styles.warnCard}>
                <div className={styles.warnCardTitle}>3. Members set to Private</div>
                <div className={styles.warnCardBody}>Ask members to set their org membership to <strong>Public</strong> in the org settings.</div>
              </div>
              <div className={styles.warnCard}>
                <div className={styles.warnCardTitle}>4. Not a GitHub Organisation</div>
                <div className={styles.warnCardBody}>Only GitHub Orgs have multiple members. Create one at <strong>github.com/organizations/new</strong>.</div>
              </div>
            </div>
            <a href="/api/debug" target="_blank" className={styles.warnDebugBtn}>🔎 Run diagnostics at /api/debug</a>
          </div>
        )}

        {/* ══════════════ MEMBERS TAB ══════════════ */}
        {tab === "members" && (
          <>
            {/* Stat strip */}
            <div className={styles.statStrip}>
              {stats.map((s, i) => (
                <div key={i} className={styles.statCell + (i === 0 ? " " + styles.statActive : "")}>
                  <div className={styles.statNum}>{s.n}</div>
                  <div className={styles.statLbl}>{s.l}</div>
                </div>
              ))}
            </div>

            {/* Weekly bar chart */}
            {(loading || digest) && (
              <div className={styles.chartCard}>
                <div className={styles.chartHeader}>
                  <span className={styles.chartTitle}>📊 Weekly activity</span>
                  {digest && (
                    <span className={styles.chartMeta}>
                      Top: <strong>{digest.topContributor}</strong>
                      {" · "}Peak: <strong>{digest.mostActiveDayCount} commits</strong>
                      {" · "}All-time: <strong>{digest.totalCommits.toLocaleString()}</strong>
                    </span>
                  )}
                </div>
                <div className={styles.chart}>
                  {(loading
                    ? Array.from({length:7}, (_,i) => ({ day: `d${i}`, count: 0 }))
                    : digest?.dailyBreakdown ?? []
                  ).map((d, i) => {
                    const max = digest ? Math.max(...digest.dailyBreakdown.map(x => x.count), 1) : 1;
                    const pct = loading ? 20 + i * 8 : Math.max(d.count > 0 ? 6 : 0, Math.round((d.count / max) * 100));
                    return (
                      <div key={d.day} className={styles.bar}>
                        <span className={styles.barCount}>{!loading && d.count > 0 ? d.count : ""}</span>
                        <div className={styles.barTrack}>
                          <div className={styles.barFill + (loading ? " " + styles.barSkeleton : "")} style={{ height: `${pct}%` }} />
                        </div>
                        <span className={styles.barLabel}>
                          {loading ? "···" : new Date(d.day).toLocaleDateString("en-US", { weekday: "short" })}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Search */}
            <div className={styles.filterBar}>
              <div className={styles.searchWrap}>
                <span className={styles.searchIcon}>🔍</span>
                <input className={styles.searchInput} placeholder="Search by name, username, or email…"
                  value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
              </div>
              <button className={styles.filterBtn}>Member type ▾</button>
            </div>

            {/* Table */}
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.thCheck}><input type="checkbox" className={styles.chk} /></th>
                  <th className={styles.th}>Name ↕</th>
                  <th className={styles.th}>Username ↕</th>
                  <th className={styles.th}>Email ↕</th>
                  <th className={styles.th}>Commits ↕</th>
                  <th className={styles.th}>Contribution</th>
                  <th className={styles.th}>Last commit ↕</th>
                  <th className={styles.th}></th>
                </tr>
              </thead>
              <tbody>
                {loading
                  ? Array.from({length: 6}).map((_, i) => (
                      <tr key={i} className={styles.tr}>
                        <td className={styles.tdChk}><div className={styles.sk} style={{width:14,height:14}} /></td>
                        <td className={styles.td}><div className={styles.skRow} /></td>
                        <td className={styles.td}><div className={styles.skRow} style={{width:"60%"}} /></td>
                        <td className={styles.td}><div className={styles.skRow} style={{width:"70%"}} /></td>
                        <td className={styles.td}><div className={styles.skRow} style={{width:50}} /></td>
                        <td className={styles.td}><div className={styles.skRow} style={{width:100}} /></td>
                        <td className={styles.td}><div className={styles.skRow} style={{width:70}} /></td>
                        <td />
                      </tr>
                    ))
                  : paged.length === 0
                    ? <tr><td colSpan={8} className={styles.empty}>No members found</td></tr>
                    : paged.map(m => {
                        const pct   = Math.round((m.commitCount / maxCommits) * 100);
                        const isCtx = ctxMenu === m.login;
                        return (
                          <tr key={m.login} className={styles.tr}>
                            <td className={styles.tdChk}><input type="checkbox" className={styles.chk} /></td>
                            <td className={styles.td}>
                              <div className={styles.nameCell}>
                                <img src={m.avatar_url} alt={m.login} className={styles.rowAvatar}
                                  onError={e => { (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.login}`; }} />
                                <div>
                                  <div className={styles.memberName}>{m.name}</div>
                                  {m.bio && <div className={styles.memberBio}>{m.bio.slice(0, 40)}</div>}
                                </div>
                              </div>
                            </td>
                            <td className={styles.td}>
                              <a href={m.profileUrl} target="_blank" rel="noopener noreferrer" className={styles.loginLink}>@{m.login}</a>
                              <div className={styles.rankBadge}>#{m.rank}</div>
                            </td>
                            <td className={styles.tdEmail}>
                              {m.email !== "—"
                                ? <a href={"mailto:" + m.email} className={styles.emailLink}>{m.email}</a>
                                : <span className={styles.emailNone}>not public</span>
                              }
                            </td>
                            <td className={styles.tdCommits}>
                              <span className={styles.commitBadge}>{m.commitCount.toLocaleString()}</span>
                            </td>
                            <td className={styles.tdBar}>
                              <div className={styles.contribBar}>
                                <div className={styles.contribFill} style={{width: `${pct}%`}} />
                              </div>
                              <span className={styles.contribPct}>{pct}%</span>
                            </td>
                            <td className={styles.tdDate}>{fmtDate(m.lastCommitDate)}</td>
                            <td className={styles.tdMenu}>
                              <div className={styles.menuWrap}>
                                <button className={styles.menuDots}
                                  onClick={e => { e.stopPropagation(); setCtxMenu(isCtx ? null : m.login); }}>···</button>
                                {isCtx && (
                                  <div className={styles.ctxMenu} onClick={e => e.stopPropagation()}>
                                    <a href={m.profileUrl} target="_blank" rel="noopener noreferrer" className={styles.ctxItem}>🐙 View GitHub profile</a>
                                    {m.email !== "—" && <a href={"mailto:" + m.email} className={styles.ctxItem}>✉ Send email</a>}
                                    <button className={styles.ctxItem + " " + styles.ctxDanger}>🔴 Remove from org</button>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                }
              </tbody>
            </table>

            {/* Activity feed */}
            {digest && digest.recentActivity.length > 0 && (
              <div className={styles.feedCard}>
                <div className={styles.feedHeader}>
                  <span className={styles.feedTitle}>🔔 Recent commits this week</span>
                  <span className={styles.feedBadge}>{digest.recentActivity.length} commits</span>
                </div>
                {digest.recentActivity.map(item => (
                  <div key={item.sha} className={styles.feedRow}>
                    <img src={item.avatar_url} alt={item.author} className={styles.feedAvatar}
                      onError={e => { (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/bottts/svg?seed=${item.author}`; }} />
                    <div className={styles.feedBody}>
                      <div className={styles.feedTop}>
                        <strong className={styles.feedAuthor}>{item.author}</strong>
                        <span className={styles.feedRepo}>📁 {item.repo}</span>
                      </div>
                      <div className={styles.feedMsg}>{item.message}</div>
                    </div>
                    <div className={styles.feedRight}>
                      <code className={styles.sha}>{item.sha}</code>
                      <span className={styles.feedTime}>{timeAgo(item.date)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Pagination */}
            <div className={styles.pagination}>
              <span className={styles.pageInfo}>Page {page} of {totalPages}</span>
              <div className={styles.pageNums}>
                {pageNums().map((n, i) =>
                  n === "..."
                    ? <span key={`e${i}`} className={styles.pageEllipsis}>…</span>
                    : <button key={n}
                        className={styles.pageBtn + (page === n ? " " + styles.pageBtnActive : "")}
                        onClick={() => setPage(n as number)}>{n}</button>
                )}
              </div>
              <button className={styles.nextBtn} disabled={page === totalPages}
                onClick={() => setPage(p => Math.min(p + 1, totalPages))}>Next</button>
            </div>
          </>
        )}

        {/* ══════════════ PROJECTS TAB ══════════════ */}
        {tab === "projects" && (
          <>
            {/* Repo stats strip */}
            <div className={styles.statStrip}>
              {[
                { n: reposLoading ? "—" : filteredRepos.length,                                              l: "Repositories"   },
                { n: reposLoading ? "—" : repos.filter(r => !r.isPrivate).length,                           l: "Public"         },
                { n: reposLoading ? "—" : repos.filter(r => r.isPrivate).length,                            l: "Private"        },
                { n: reposLoading ? "—" : repos.reduce((s, r) => s + r.commitCount, 0).toLocaleString(),    l: "Total commits"  },
                { n: reposLoading ? "—" : repos.reduce((s, r) => s + r.openIssues, 0),                      l: "Open issues"    },
                { n: reposLoading ? "—" : repos.reduce((s, r) => s + r.stars, 0),                           l: "⭐ Stars"       },
              ].map((s, i) => (
                <div key={i} className={styles.statCell + (i === 0 ? " " + styles.statActive : "")}>
                  <div className={styles.statNum}>{s.n}</div>
                  <div className={styles.statLbl}>{s.l}</div>
                </div>
              ))}
            </div>

            {/* Repo search + language filter */}
            <div className={styles.filterBar}>
              <div className={styles.searchWrap}>
                <span className={styles.searchIcon}>🔍</span>
                <input className={styles.searchInput} placeholder="Search repositories…"
                  value={repoSearch} onChange={e => setRepoSearch(e.target.value)} />
              </div>
              <div className={styles.langFilterWrap}>
                {allLangs.slice(0, 8).map(lang => (
                  <button key={lang}
                    className={styles.langChip + (langFilter === lang ? " " + styles.langChipActive : "")}
                    onClick={() => setLangFilter(lang)}>
                    {lang !== "All" && (
                      <span className={styles.langDot} style={{ background: LANG_COLORS[lang] ?? "#64748b" }} />
                    )}
                    {lang}
                  </button>
                ))}
              </div>
            </div>

            {/* Repo grid */}
            {reposLoading ? (
              <div className={styles.repoGrid}>
                {Array.from({length: 6}).map((_, i) => (
                  <div key={i} className={styles.repoCardSkeleton} />
                ))}
              </div>
            ) : filteredRepos.length === 0 ? (
              <div className={styles.empty}>No repositories found</div>
            ) : (
              <div className={styles.repoGrid}>
                {filteredRepos.map(r => (
                  <a key={r.full_name} href={r.url} target="_blank" rel="noopener noreferrer"
                    className={styles.repoCard}>

                    {/* Card header */}
                    <div className={styles.repoCardTop}>
                      <span className={styles.repoIcon}>{r.isPrivate ? "🔒" : "📂"}</span>
                      <span className={styles.repoName}>{r.name}</span>
                      {r.isPrivate && <span className={styles.repoPrivateBadge}>Private</span>}
                    </div>

                    {/* Description */}
                    <p className={styles.repoDesc}>
                      {r.description || <em style={{color:"#334155"}}>No description</em>}
                    </p>

                    {/* Topics */}
                    {r.topics.length > 0 && (
                      <div className={styles.repoTopics}>
                        {r.topics.slice(0, 4).map(t => (
                          <span key={t} className={styles.repoTopic}>{t}</span>
                        ))}
                      </div>
                    )}

                    {/* Stats row */}
                    <div className={styles.repoStats}>
                      {r.language && (
                        <span className={styles.repoLang}>
                          <span className={styles.repoLangDot} style={{ background: LANG_COLORS[r.language] ?? "#64748b" }} />
                          {r.language}
                        </span>
                      )}
                      <span className={styles.repoStat}>⭐ {r.stars}</span>
                      <span className={styles.repoStat}>🍴 {r.forks}</span>
                      {r.openIssues > 0 && <span className={styles.repoStat}>🔴 {r.openIssues}</span>}
                    </div>

                    {/* Commit count bar */}
                    <div className={styles.repoCommitRow}>
                      <span className={styles.repoCommitCount}>{r.commitCount.toLocaleString()} commits</span>
                      <span className={styles.repoCommitDate}>pushed {timeAgo(r.pushedAt)}</span>
                    </div>
                    <div className={styles.repoCommitBar}>
                      <div className={styles.repoCommitBarFill}
                        style={{ width: `${Math.min(100, Math.round((r.commitCount / Math.max(...repos.map(x => x.commitCount), 1)) * 100))}%` }} />
                    </div>

                    {/* Contributors */}
                    {r.contributors.length > 0 && (
                      <div className={styles.repoContribs}>
                        {r.contributors.map(c => (
                          <img key={c.login} src={c.avatar_url} alt={c.login} title={`${c.login} · ${c.contributions} commits`}
                            className={styles.repoContribAvatar}
                            onError={e => { (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/bottts/svg?seed=${c.login}`; }} />
                        ))}
                        <span className={styles.repoContribCount}>{r.contributors.length} contributor{r.contributors.length !== 1 ? "s" : ""}</span>
                      </div>
                    )}

                    {/* License */}
                    {r.license && <span className={styles.repoLicense}>📜 {r.license}</span>}
                  </a>
                ))}
              </div>
            )}
          </>
        )}

      </main>
    </div>
  );
}
