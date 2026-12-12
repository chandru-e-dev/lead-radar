import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { searchLeads } from "@/lib/leads.functions";
import type { Lead, SearchWeights } from "@/lib/leads.server";
import { LeadCard } from "@/components/lead-card";
import { StatsBar } from "@/components/stats-bar";
import { SearchManager } from "@/components/search-manager";
import {
  LEAD_STATUSES,
  deleteSearch,
  downloadCsv,
  getAllLeadStates,
  getSavedSearches,
  getSeenUrls,
  leadsToCsv,
  recordSeenUrls,
  saveSearch,
  setLeadState,
  updateSearch,
  type LeadStatus,
  type SavedSearch,
} from "@/lib/lead-store";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Lead Radar — find clients who are asking for help" },
      {
        name: "description",
        content:
          "Scan freelance marketplaces, Reddit, X, GitHub and the web for people hiring freelancers or asking for project help — with client details, competition, follow-up messages and a ready outreach message.",
      },
      { property: "og:title", content: "Lead Radar" },
      {
        property: "og:description",
        content: "Find clients from their latest posts and know exactly what to send.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const SOURCES = [
  { id: "upwork", label: "Upwork" },
  { id: "freelancer", label: "Freelancer.com" },
  { id: "contra", label: "Contra" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "reddit", label: "Reddit" },
  { id: "x", label: "X / Twitter" },
  { id: "github", label: "GitHub" },
  { id: "forums", label: "Forums (HN, Indie Hackers, Quora)" },
  { id: "facebook", label: "Facebook groups" },
  { id: "web", label: "Whole web" },
  { id: "r_github", label: "GitHub · Reach" },
  { id: "r_youtube", label: "YouTube · Reach" },
  { id: "r_bilibili", label: "Bilibili · Reach" },
  { id: "r_reddit", label: "Reddit · Reach" },
  { id: "r_twitter", label: "X · Reach" },
  { id: "r_linkedin", label: "LinkedIn · Reach" },
  { id: "r_xhs", label: "小红书 · Reach" },
  { id: "r_boss", label: "Boss直聘 · Reach" },
] as const;
type SourceId = (typeof SOURCES)[number]["id"];

type Usage = { firecrawlCredits: number; aiTokens: number; aiProvider: string };

function Index() {
  const [service, setService] = useState("");
  const [keywords, setKeywords] = useState("");
  const [sources, setSources] = useState<SourceId[]>(["linkedin", "reddit", "forums", "web"]);
  const [filter, setFilter] = useState("all");
  const [country, setCountry] = useState("");
  const [countryFilter, setCountryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | LeadStatus>("all");
  const [weights, setWeights] = useState<SearchWeights>({
    budget: 0.25,
    recency: 0.25,
    competition: 0.25,
    country: 0.25,
  });
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setSearches(getSavedSearches());
  }, []);

  const search = useServerFn(searchLeads);
  const m = useMutation({
    mutationFn: search,
    onSuccess: (r) => {
      setFilter("all");
      setCountryFilter("all");
      setStatusFilter("all");
      if (r.usage.aiProvider !== "-") setUsage(r.usage);
      if (r.leads.length > 0) {
        recordSeenUrls(r.leads.map((l) => l.url));
        setTick((t) => t + 1);
      }
      if (r.error) toast.error(r.error);
    },
    onError: () => toast.error("Search failed. Please try again."),
  });

  const runSearch = (data: {
    service: string;
    keywords: string;
    sources: string[];
    country: string;
  }) => {
    m.mutate({
      data: {
        ...data,
        historyUrls: [...getSeenUrls()],
        weights,
      },
    });
  };

  const leads = m.data?.leads ?? [];
  const leadStates = getAllLeadStates();
  const sourceNames = Array.from(
    new Set(leads.map((l) => l.source.split(/[ —–-]/)[0] ?? l.source)),
  );
  const countries = Array.from(new Set(leads.map((l) => l.country || "Unknown"))).sort();
  const shown = leads.filter(
    (l) =>
      (filter === "all" || l.source.startsWith(filter)) &&
      (countryFilter === "all" || (l.country || "Unknown") === countryFilter) &&
      (statusFilter === "all" || (leadStates[l.url]?.status ?? "new") === statusFilter),
  );
  const statusCounts = new Map<LeadStatus, number>(LEAD_STATUSES.map((s) => [s, 0]));
  for (const l of leads) {
    const s = leadStates[l.url]?.status ?? "new";
    statusCounts.set(s, (statusCounts.get(s) ?? 0) + 1);
  }

  const copyAll = () => {
    if (!leads.length) return;
    const text = leads
      .map((l) => `${l.clientName} (${l.source}) — ${l.url}\n\n${l.suggestedMessage}`)
      .join("\n\n---\n\n");
    void navigator.clipboard.writeText(text);
    toast.success(`Copied ${leads.length} outreach messages`);
  };

  const exportCsv = () => {
    if (!leads.length) return;
    downloadCsv(`lead-radar-${new Date().toISOString().slice(0, 10)}.csv`, leadsToCsv(leads));
    toast.success("CSV downloaded");
  };

  const changeStatus = (url: string, status: LeadStatus) => {
    const patch: { status: LeadStatus; contactedAt?: string } = { status };
    if (status === "contacted") patch.contactedAt = new Date().toISOString();
    setLeadState(url, patch);
    setTick((t) => t + 1);
  };

  // Auto-scan scheduler: runs due saved searches while this tab is open.
  useEffect(() => {
    const lastRuns: Record<string, number> = JSON.parse(
      localStorage.getItem("leadradar.scheduleRuns") ?? "{}",
    );
    const saveRuns = () => localStorage.setItem("leadradar.scheduleRuns", JSON.stringify(lastRuns));

    const maybeRun = () => {
      const now = Date.now();
      for (const s of getSavedSearches()) {
        if (s.schedule === "off") continue;
        const last = lastRuns[s.id] ?? 0;
        const gap = s.schedule === "daily" ? 24 * 3600_000 : 7 * 24 * 3600_000;
        if (now - last < gap || now - last > gap + 60_000) continue;
        lastRuns[s.id] = now;
        m.mutate(
          {
            data: {
              service: s.service,
              keywords: s.keywords,
              sources: s.sources,
              country: s.country,
              historyUrls: [...getSeenUrls()],
              weights,
            },
          },
          {
            onSuccess: (r) => {
              saveRuns();
              if (!r.error && r.leads.length > 0 && "Notification" in window) {
                try {
                  new Notification(`Lead Radar: ${s.name}`, {
                    body: `${r.leads.length} new lead${r.leads.length === 1 ? "" : "s"} found.`,
                  });
                } catch {
                  /* notifications unavailable */
                }
              }
            },
          },
        );
      }
      saveRuns();
    };
    const id = setInterval(maybeRun, 60_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weights]);

  if (typeof window === "undefined") return null;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b bg-card/60 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] items-center gap-3 px-5 py-4">
          <span className="relative grid size-8 place-items-center rounded-full bg-gradient-primary">
            <span className="absolute inset-1 rounded-full border-2 border-primary-foreground/60" />
            <span className="size-1.5 rounded-full bg-primary-foreground" />
          </span>
          <span className="text-lg font-black tracking-tight">Lead Radar</span>
          <span className="ml-auto rounded-full bg-muted px-3 py-1 text-[11px] font-medium text-muted-foreground">
            Freelance-first scanning
          </span>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1500px] gap-8 px-5 py-8 lg:grid-cols-[400px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <h1 className="text-4xl font-black leading-[1.05] tracking-tight">
            Find people already asking for <span className="text-primary">what you sell.</span>
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            We scan freelance marketplaces, communities and social posts for people hiring
            freelancers or asking for project help — then size up each lead and draft your first
            message.
          </p>

          <SearchManager
            searches={searches}
            current={{ service, keywords, sources: [...sources], country }}
            onRun={(s) => {
              runSearch({
                service: s.service,
                keywords: s.keywords,
                sources: s.sources,
                country: s.country,
              });
              toast(`Running saved search: ${s.name}`);
            }}
            onDelete={(id) => {
              deleteSearch(id);
              setSearches(getSavedSearches());
            }}
            onSchedule={(id, schedule) => {
              updateSearch(id, { schedule });
              setSearches(getSavedSearches());
              if (
                schedule !== "off" &&
                "Notification" in window &&
                Notification.permission === "default"
              ) {
                void Notification.requestPermission();
              }
            }}
            onSaveCurrent={(name) => {
              saveSearch({
                name,
                service: service.trim(),
                keywords: keywords.trim(),
                sources: [...sources],
                country: country.trim(),
                schedule: "off",
              });
              setSearches(getSavedSearches());
            }}
          />

          <form
            className="mt-4 grid gap-4 rounded-2xl border bg-card p-5 shadow-elegant"
            onSubmit={(e) => {
              e.preventDefault();
              runSearch({ service, keywords, sources: [...sources], country });
            }}
          >
            <label className="grid gap-1.5 text-sm font-medium">
              What do you offer?
              <Input
                required
                minLength={2}
                value={service}
                onChange={(e) => setService(e.target.value)}
                placeholder="e.g. Shopify website development"
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Extra keywords (optional)
              <Input
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="e.g. ecommerce, startup, UK"
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Client country (optional)
              <Input
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g. United States — leave empty for worldwide"
              />
            </label>

            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Where to look</span>
              <div className="flex flex-wrap gap-2">
                {SOURCES.map((s) => (
                  <button
                    type="button"
                    key={s.id}
                    aria-pressed={sources.includes(s.id)}
                    onClick={() =>
                      setSources((prev) =>
                        prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id],
                      )
                    }
                    className="rounded-full border px-3.5 py-1.5 text-sm transition-colors aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-2 rounded-xl bg-muted/60 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Scoring weights</span>
                <span className="text-[11px] text-muted-foreground">used in AI analysis</span>
              </div>
              <WeightSlider
                label="Budget / timeline"
                value={weights.budget}
                onChange={(v) => setWeights((w) => ({ ...w, budget: v }))}
              />
              <WeightSlider
                label="Recency"
                value={weights.recency}
                onChange={(v) => setWeights((w) => ({ ...w, recency: v }))}
              />
              <WeightSlider
                label="Low competition"
                value={weights.competition}
                onChange={(v) => setWeights((w) => ({ ...w, competition: v }))}
              />
              <WeightSlider
                label="Requested country"
                value={weights.country}
                onChange={(v) => setWeights((w) => ({ ...w, country: v }))}
              />
            </div>

            <Button
              type="submit"
              size="lg"
              className="bg-gradient-primary"
              disabled={m.isPending || sources.length === 0}
            >
              {m.isPending ? "Scanning…" : "Find clients"}
            </Button>
          </form>
        </aside>

        <section className="min-w-0">
          {m.isPending && (
            <div className="grid place-items-center rounded-2xl border border-dashed bg-card py-24 text-center">
              <div className="relative size-24 rounded-full border-2 border-primary/30">
                <div className="absolute inset-3 rounded-full border border-primary/30" />
                <div
                  className="animate-radar absolute inset-0 rounded-full"
                  style={{
                    background: "conic-gradient(from 0deg, transparent 70%, var(--primary))",
                  }}
                />
              </div>
              <p className="mt-6 font-semibold">Deep-scanning posts across your sources</p>
              <p className="text-sm text-muted-foreground">This can take 1–2 minutes.</p>
            </div>
          )}

          {!m.isPending && leads.length > 0 && (
            <>
              <StatsBar leads={leads} states={leadStates} usage={usage} />
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  onClick={copyAll}
                  className="rounded-full bg-foreground px-4 py-1.5 text-xs font-semibold text-background"
                >
                  Copy all messages
                </button>
                <button
                  onClick={exportCsv}
                  className="rounded-full border px-4 py-1.5 text-xs font-semibold"
                >
                  Export CSV
                </button>
                {["all", ...sourceNames].map((s) => (
                  <button
                    key={s}
                    aria-pressed={filter === s}
                    onClick={() => setFilter(s)}
                    className="rounded-full bg-muted px-3 py-1 text-xs font-medium capitalize aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    {s === "all" ? `All sources (${leads.length})` : s.toLowerCase()}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Status
                </span>
                <button
                  aria-pressed={statusFilter === "all"}
                  onClick={() => setStatusFilter("all")}
                  className="rounded-full bg-muted px-3 py-1 text-xs font-medium aria-pressed:bg-foreground aria-pressed:text-background"
                >
                  All ({leads.length})
                </button>
                {LEAD_STATUSES.map((s) => (
                  <button
                    key={s}
                    aria-pressed={statusFilter === s}
                    onClick={() => setStatusFilter(s)}
                    className="rounded-full bg-muted px-3 py-1 text-xs font-medium capitalize aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    {s} ({statusCounts.get(s) ?? 0})
                  </button>
                ))}
              </div>
              {countries.length > 1 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Country
                  </span>
                  {["all", ...countries].map((c) => (
                    <button
                      key={c}
                      aria-pressed={countryFilter === c}
                      onClick={() => setCountryFilter(c)}
                      className="rounded-full bg-muted px-3 py-1 text-xs font-medium aria-pressed:bg-foreground aria-pressed:text-background"
                    >
                      {c === "all"
                        ? "All"
                        : `${c} (${leads.filter((l) => (l.country || "Unknown") === c).length})`}
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-5 grid gap-4">
                {shown.map((l) => (
                  <LeadCard
                    key={l.url}
                    lead={l}
                    status={leadStates[l.url]?.status ?? "new"}
                    onChangeStatus={(s) => changeStatus(l.url, s)}
                    onChangeNotes={(notes) => {
                      setLeadState(l.url, { notes });
                      setTick((t) => t + 1);
                    }}
                  />
                ))}
                {shown.length === 0 && (
                  <p className="rounded-2xl border bg-card p-8 text-center text-muted-foreground">
                    No leads match the current filters.
                  </p>
                )}
              </div>
            </>
          )}

          {!m.isPending && !m.data && (
            <div className="grid gap-4 rounded-2xl border border-dashed bg-card p-10 text-center">
              <p className="text-lg font-semibold">Your leads will appear here</p>
              <p className="text-sm text-muted-foreground">
                Tell us what you offer and pick where to look.
              </p>
            </div>
          )}

          {!m.isPending && m.data && leads.length === 0 && (
            <p className="rounded-2xl border bg-card p-8 text-muted-foreground">
              {m.data.error ?? "No posts found this time. Try different keywords or sources."}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

function WeightSlider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="grid gap-1">
      <span className="flex items-center justify-between text-xs font-medium text-muted-foreground">
        {label}
        <span className="font-semibold text-foreground">{Math.round(value * 100)}%</span>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="w-full accent-primary"
      />
    </label>
  );
}
