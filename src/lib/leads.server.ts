import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { streamResponse } from "@lovable.dev/ai-gateway";

function envVar(name: string): string | undefined {
  return (
    process.env[name] ?? (import.meta as { env?: Record<string, string | undefined> }).env?.[name]
  );
}

export type Lead = {
  title: string;
  url: string;
  source: string;
  clientName: string;
  clientDetails: string;
  need: string;
  budgetOrTimeline: string;
  competition: string;
  fitScore: number;
  suggestedMessage: string;
  country: string;
  followUps?: string[];
};

export type SearchWeights = {
  budget: number;
  recency: number;
  competition: number;
  country: number;
};

export type SearchInput = {
  service: string;
  keywords: string;
  sources: string[];
  country: string;
  historyUrls?: string[];
  weights?: SearchWeights;
};

export type SearchResult = {
  leads: Lead[];
  error?: string;
  usage: { firecrawlCredits: number; aiTokens: number; aiProvider: string };
};

const SOURCE_QUERIES: Record<string, string> = {
  linkedin: "site:linkedin.com/posts",
  reddit: "site:reddit.com (r/forhire OR r/slavelabour OR r/hiring OR r/freelance OR r/startups)",
  x: "site:x.com",
  forums: "(site:indiehackers.com OR site:news.ycombinator.com OR site:quora.com)",
  facebook: "site:facebook.com/groups",
  github: "site:github.com (discussions OR issues)",
  upwork: "site:upwork.com",
  freelancer: "site:freelancer.com/projects",
  contra: "site:contra.com",
  web: "",
};

const EXCLUDE_FULL_TIME = ' -"full-time" -permanent -careers';

const SELF_HOSTED_SOURCE_KEYWORDS: Record<string, string> = {
  linkedin: "linkedin",
  reddit: "reddit",
  x: "x twitter",
  forums: "indiehackers hacker news quora",
  facebook: "facebook",
  github: "github",
  upwork: "upwork",
  freelancer: "freelancer",
  contra: "contra",
  web: "",
};

function plainIntent(intent: string): string {
  return intent
    .replace(/"[^"]*"/g, (m) => m.slice(1, -1))
    .replace(/\s+OR\s+/gi, " ")
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function selfHostedQuery(intent: string, source: string): string {
  const plain = plainIntent(intent);
  const kw = SELF_HOSTED_SOURCE_KEYWORDS[source] ?? "";
  return kw ? `${plain} ${kw}`.trim() : plain;
}

const SEARXNG_NEGATIVE =
  ' -"full-time" -permanent -careers -fiverr -toptal -"hire web developers" -"logo design services" -"website design services"';

function searxngQuery(intent: string, source: string, country: string): string {
  const siteQuery = SOURCE_QUERIES[source] ?? "";
  const plain = plainIntent(intent);
  const where = country ? ` ${country}` : "";
  return `${siteQuery ? `${siteQuery} ` : ""}${plain}${where}${SEARXNG_NEGATIVE}`.trim();
}

const MARKETPLACE_HOST_RE =
  /(^|\.)(upwork\.com|fiverr\.com|freelancer\.com|toptal\.com|peopleperhour\.com|useme\.com|vollna\.com|guru\.com|arc\.dev|behance\.net|99designs\.com|designcrowd\.com|simplyhired\.com|indeed\.com|ziprecruiter\.com)$/i;

const MARKETPLACE_SOURCES = new Set(["upwork", "freelancer", "contra"]);

function isMarketplaceUrl(url: string): boolean {
  if (!/^https?:\/\/[^/]+\//i.test(url)) return true;
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return true;
  }
  if (!host) return true;
  return MARKETPLACE_HOST_RE.test(host);
}

const REACH_CHANNELS: Record<string, string> = {
  r_github: "github",
  r_youtube: "youtube",
  r_bilibili: "bilibili",
  r_reddit: "reddit",
  r_twitter: "twitter",
  r_linkedin: "linkedin",
  r_xhs: "xiaohongshu",
  r_boss: "boss",
};

const execFileAsync = promisify(execFile);

type ReachItem = {
  url?: string;
  title?: string;
  text?: string;
  author?: string;
  published_at?: string;
};

async function reachSearch(channel: string, query: string): Promise<FcResult[]> {
  try {
    const { stdout } = await execFileAsync(
      "agent-reach",
      [channel, "search", query, "--limit", "10"],
      {
        timeout: 25_000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    const json = JSON.parse(stdout) as { ok?: boolean; items?: ReachItem[] };
    if (!json.ok || !Array.isArray(json.items)) return [];
    return json.items.flatMap((i): FcResult[] => {
      if (!i.url) return [];
      return [
        {
          url: i.url,
          title: i.title ?? "",
          description: (i.text ?? "").slice(0, 1200),
          markdown: i.text ?? "",
        },
      ];
    });
  } catch (e) {
    console.warn(`agent-reach ${channel} search failed:`, e);
    return [];
  }
}

type FcResult = {
  url?: string;
  title?: string;
  description?: string;
  markdown?: string;
  publishedAt?: string;
};
type FcSearch = { results: FcResult[]; creditsUsed: number };

const SEARXNG_ENGINES: Record<string, string> = {
  web: "google,bing,brave",
  linkedin: "google,bing,brave",
  reddit: "google,bing,brave",
  x: "google,bing,brave",
  facebook: "google,bing,brave",
  github: "google,bing,brave",
  upwork: "google,bing,brave",
  freelancer: "google,bing,brave",
  contra: "google,bing,brave",
  forums: "hackernews,google,bing,brave",
};

const SEARXNG_ENGINES_ALT: Record<string, string> = {
  web: "brave",
  linkedin: "google",
  reddit: "brave",
  x: "bing",
  facebook: "bing",
  github: "google",
  upwork: "google",
  freelancer: "google",
  contra: "google",
  forums: "hackernews,brave",
};

async function searxngSearch(query: string, engines?: string, page = 1): Promise<FcSearch> {
  const base = (envVar("SEARXNG_ENDPOINT") ?? "").replace(/\/+$/, "");
  const url = new URL(`${base}/search`);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("safesearch", "0");
  if (page > 1) url.searchParams.set("pageno", String(page));
  if (engines) url.searchParams.set("engines", engines);
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new SearchFailed(res.status);
  const json = (await res.json()) as {
    results?: Array<{
      url?: string;
      title?: string;
      content?: string;
      publishedDate?: string | null;
    }>;
  };
  const results: FcResult[] = (json.results ?? []).flatMap((r) =>
    r.url
      ? [
          {
            url: r.url,
            title: r.title ?? "",
            description: (r.content ?? "").slice(0, 1200),
            markdown: r.content ?? "",
            publishedAt: r.publishedDate ?? undefined,
          },
        ]
      : [],
  );
  return { results, creditsUsed: 0 };
}

function mergeSearxngPages(pages: FcSearch[]): FcSearch {
  const seen = new Set<string>();
  const results = pages
    .flatMap((p) => p.results)
    .filter((r) => r.url && !seen.has(r.url) && seen.add(r.url));
  return { results, creditsUsed: 0 };
}

async function searxngSearchWithFallback(query: string, engines?: string): Promise<FcSearch> {
  const first = mergeSearxngPages([
    await searxngSearch(query, engines, 1),
    await searxngSearch(query, engines, 2),
  ]);
  if (first.results.length === 0) {
    await sleep(1200);
    return mergeSearxngPages([
      await searxngSearch(query, "google", 1),
      await searxngSearch(query, "google", 2),
    ]);
  }
  return first;
}

async function runSearxngPlans(
  plans: { query: string; source: string }[],
  enginesMap: Record<string, string>,
): Promise<PromiseSettledResult<FcSearch>[]> {
  const runBatch = (map: Record<string, string>) => {
    const out = new Array<PromiseSettledResult<FcSearch>>(plans.length);
    let next = 0;
    const worker = async () => {
      while (next < plans.length) {
        const i = next++;
        await sleep(700);
        try {
          const engines = map[plans[i]!.source] ?? "google,bing,brave";
          out[i] = {
            status: "fulfilled",
            value: await searxngSearchWithFallback(plans[i]!.query, engines),
          };
        } catch (reason) {
          out[i] = { status: "rejected", reason };
        }
      }
    };
    return Promise.all(Array.from({ length: Math.min(3, plans.length) }, worker)).then(() => out);
  };

  const settled = await runBatch(enginesMap);
  const gotAny = settled.some((r) => r.status === "fulfilled" && r.value.results.length > 0);
  if (gotAny) return settled;

  await sleep(1500);
  const alt = await runBatch(SEARXNG_ENGINES_ALT);
  return alt.map((r, i) => {
    if (r.status === "fulfilled" && r.value.results.length > 0) return r;
    return settled[i]!;
  });
}

class OutOfCredits extends Error {}
class RateLimited extends Error {
  constructor(public retryAfter: number) {
    super(`Rate limited for ${retryAfter}s`);
    this.name = "RateLimited";
  }
}
class SearchFailed extends Error {
  constructor(public status: number) {
    super(`Search failed [${status}]`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function settleConcurrently<T>(
  tasks: (() => Promise<T>)[],
  limit: number,
): Promise<PromiseSettledResult<T>[]> {
  const out = new Array<PromiseSettledResult<T>>(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      try {
        out[i] = { status: "fulfilled", value: await tasks[i]!() };
      } catch (reason) {
        out[i] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

const LEADS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["leads"],
  properties: {
    leads: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "title",
          "url",
          "source",
          "clientName",
          "clientDetails",
          "need",
          "budgetOrTimeline",
          "competition",
          "fitScore",
          "suggestedMessage",
          "country",
        ],
        properties: {
          title: { type: "string" },
          url: { type: "string" },
          source: { type: "string" },
          clientName: { type: "string" },
          clientDetails: { type: "string" },
          need: { type: "string" },
          budgetOrTimeline: { type: "string" },
          competition: { type: "string" },
          fitScore: { type: "number" },
          suggestedMessage: { type: "string" },
          country: { type: "string" },
          followUps: {
            type: "array",
            items: { type: "string" },
          },
        },
      },
    },
  },
};

async function analyzeWithInception(opts: {
  key: string;
  system: string;
  prompt: string;
}): Promise<{ text: string; tokens: number }> {
  const baseUrl = (envVar("INCEPTION_API_URL") ?? "https://api.inceptionlabs.ai/v1").replace(
    /\/+$/,
    "",
  );
  const model = envVar("INCEPTION_MODEL") ?? "mercury-3";
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.key}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: opts.system },
        { role: "user", content: opts.prompt },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "leads", strict: true, schema: LEADS_SCHEMA },
      },
    }),
  });
  if (!res.ok) throw new Error(`Inception API failed [${res.status}]: ${await res.text()}`);
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { total_tokens?: number };
  };
  const content = json.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim())
    throw new Error("Inception API returned no content");
  return { text: content, tokens: json.usage?.total_tokens ?? Math.ceil(content.length / 4) };
}

const DOMAIN_TERMS: [RegExp, string[]][] = [
  [
    /web|site|wordpress|shopify|frontend|developer/i,
    ["website developer", "web designer", "landing page"],
  ],
  [/app|mobile|ios|android|flutter|react native/i, ["app developer", "mobile app", "MVP"]],
  [/design|logo|brand|ui|ux|figma/i, ["graphic designer", "logo design", "UI/UX designer"]],
  [
    /seo|marketing|ads|social|growth|ppc/i,
    ["marketing agency", "SEO expert", "social media manager"],
  ],
  [/video|edit|youtube|motion|animation/i, ["video editor", "YouTube editor", "motion designer"]],
  [/writ|content|copy|blog|ghost/i, ["content writer", "copywriter", "ghostwriter"]],
  [/data|ai|ml|automation|python|scrap/i, ["automation expert", "AI developer", "data analyst"]],
  [/account|bookkeep|tax|finance/i, ["bookkeeper", "accountant", "virtual CFO"]],
  [
    /virtual assistant|admin|support|va\b/i,
    ["virtual assistant", "admin support", "executive assistant"],
  ],
];

function relatedTerms(service: string): string[] {
  const out = new Set<string>();
  for (const [re, terms] of DOMAIN_TERMS) if (re.test(service)) terms.forEach((t) => out.add(t));
  return [...out].slice(0, 3);
}

async function firecrawlSearch(query: string): Promise<FcSearch> {
  const lovable = envVar("LOVABLE_API_KEY");
  const fc = envVar("FIRECRAWL_API_KEY");
  const baseUrl = (envVar("FIRECRAWL_API_URL") ?? "").replace(/\/+$/, "");
  const viaConnector = Boolean(lovable) && !baseUrl;
  if (!baseUrl && !fc) throw new Error("Search service is not configured");
  const res = await fetch(
    baseUrl
      ? `${baseUrl}/v1/search`
      : viaConnector
        ? "https://connector-gateway.lovable.dev/firecrawl/v2/search"
        : "https://api.firecrawl.dev/v2/search",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(baseUrl
          ? {}
          : viaConnector
            ? { Authorization: `Bearer ${lovable}`, "X-Connection-Api-Key": fc }
            : { Authorization: `Bearer ${fc}` }),
      },
      body: JSON.stringify({
        query,
        limit: 10,
        tbs: "qdr:m",
        scrapeOptions: { formats: ["markdown"], onlyMainContent: true },
      }),
    },
  );
  if (res.status === 402) throw new OutOfCredits();
  if (res.status === 429) {
    let retryAfter = 15;
    try {
      const body = (await res.json()) as { retry_after_seconds?: number };
      retryAfter = body.retry_after_seconds ?? 15;
    } catch {
      /* keep default */
    }
    throw new RateLimited(retryAfter);
  }
  if (!res.ok) {
    console.error(`Firecrawl search failed [${res.status}]: ${await res.text()}`);
    throw new SearchFailed(res.status);
  }
  const json = (await res.json()) as {
    data?: { web?: FcResult[] } | FcResult[];
    creditsUsed?: number;
  };
  const results = Array.isArray(json.data)
    ? json.data.filter((r): r is FcResult => Boolean(r?.url))
    : (json.data?.web ?? []);
  return { results, creditsUsed: json.creditsUsed ?? 0 };
}

async function firecrawlSearchWithRetry(query: string): Promise<FcSearch> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await firecrawlSearch(query);
    } catch (e) {
      if (e instanceof RateLimited && attempt === 0) {
        await sleep(Math.min(e.retryAfter, 25) * 1000);
        continue;
      }
      throw e;
    }
  }
  throw new RateLimited(15);
}

function weightsClause(weights?: SearchWeights): string {
  if (!weights) return "";
  const parts: string[] = [];
  if (weights.budget > 0.01)
    parts.push(`budget/timeline evidence: ${Math.round(weights.budget * 100)}%`);
  if (weights.recency > 0.01) parts.push(`post recency: ${Math.round(weights.recency * 100)}%`);
  if (weights.competition > 0.01)
    parts.push(`low competition: ${Math.round(weights.competition * 100)}%`);
  if (weights.country > 0.01)
    parts.push(`matching the requested country: ${Math.round(weights.country * 100)}%`);
  return parts.length ? `. Weight fitScore accordingly: ${parts.join(", ")}` : "";
}

export async function findLeads(input: SearchInput): Promise<SearchResult> {
  const topic = `${input.service} ${input.keywords}`.trim();
  const where = input.country ? ` ${input.country}` : "";
  const intents = [
    `"looking for a freelancer" OR "looking for a developer" OR "looking for an expert" ${topic}${where}`,
    `"hiring a freelancer" OR "hiring freelancer" OR "hiring" ${topic}${where}`,
    `"need a" OR "need someone" ${topic}${where}`,
    `"open to freelancers" OR "open to proposals" OR "taking proposals" ${topic}${where}`,
    `"recommend" OR "anyone know" ${topic} "freelancer"${where}`,
    `"project" OR "contract" OR "gig" ${topic} "freelancer"${where}`,
    `"seeking" OR "budget" OR "quote" ${topic}${where}`,
    `"freelancer needed" OR "freelancers welcome" OR "paid project" ${topic}${where}`,
  ];
  for (const t of relatedTerms(input.service))
    intents.push(`"looking for" OR "hiring" OR "need" "${t}"${where}`);
  const sources = input.sources.length ? input.sources : ["web"];
  const fcSources = sources.filter((s) => !s.startsWith("r_"));
  const reachSources = sources.filter((s) => s.startsWith("r_"));
  const runPass = async (mode: "sx-primary" | "sx-alt" | "cloud"): Promise<SearchResult> => {
    let batches: { search: FcSearch; source: string }[] = [];
    const selfHosted = Boolean(envVar("FIRECRAWL_API_URL"));
    const useSearxng = Boolean(envVar("SEARXNG_ENDPOINT")) && mode !== "cloud";
    const enginesMap = mode === "sx-alt" ? SEARXNG_ENGINES_ALT : SEARXNG_ENGINES;
    if (fcSources.length > 0) {
      const fcPlans = fcSources.flatMap((s) =>
        intents.map((q): { query: string; source: string } => {
          if (useSearxng) return { query: searxngQuery(q, s, input.country), source: s };
          if (selfHosted) return { query: selfHostedQuery(q, s), source: s };
          const siteQuery = SOURCE_QUERIES[s] ?? "";
          const query = siteQuery ? `${siteQuery} ${q}`.trim() : `${q}${EXCLUDE_FULL_TIME}`.trim();
          return { query, source: s };
        }),
      );
      const plans = fcPlans.slice(0, 24);
      const settled = useSearxng
        ? await runSearxngPlans(plans, enginesMap)
        : await settleConcurrently(
            plans.map((p) => () => firecrawlSearchWithRetry(p.query)),
            4,
          );
      const failures = settled
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => r.reason);
      if (failures.some((f) => f instanceof OutOfCredits) && failures.length === settled.length) {
        return {
          leads: [],
          usage: { firecrawlCredits: 0, aiTokens: 0, aiProvider: "-" },
          error:
            "The search service has run out of credits. Top up your Firecrawl credits, then try again.",
        };
      }
      if (failures.length === settled.length) {
        if (failures.some((f) => f instanceof RateLimited))
          return {
            leads: [],
            usage: { firecrawlCredits: 0, aiTokens: 0, aiProvider: "-" },
            error: "Firecrawl is rate-limiting right now. Wait about a minute, then try again.",
          };
        const status = failures.find((f) => f instanceof SearchFailed)?.status;
        if (status === 401 || status === 403)
          return {
            leads: [],
            usage: { firecrawlCredits: 0, aiTokens: 0, aiProvider: "-" },
            error:
              "The search service rejected your Firecrawl key. Check the key in Connectors, then try again.",
          };
        return {
          leads: [],
          usage: { firecrawlCredits: 0, aiTokens: 0, aiProvider: "-" },
          error: "The search service is not responding right now. Please try again in a minute.",
        };
      }
      batches = settled.flatMap((r, i) =>
        r.status === "fulfilled" ? [{ search: r.value, source: plans[i]!.source }] : [],
      );
    }
    const firecrawlCredits = batches.reduce((sum, b) => sum + (b.search.creditsUsed ?? 0), 0);

    let reachResults: FcResult[] = [];
    if (reachSources.length > 0) {
      const reachQueries = [
        `"looking for a freelancer" OR "hiring a freelancer" ${topic}${where}`,
        `"need a" OR "need someone" ${topic}${where}`,
        `"freelancer needed" OR "open to proposals" ${topic}${where}`,
      ];
      const settledReach = await Promise.allSettled(
        reachSources.flatMap((s) => {
          const channel = REACH_CHANNELS[s];
          return channel ? reachQueries.map((q) => reachSearch(channel, q)) : [];
        }),
      );
      reachResults = settledReach.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    }

    const seen = new Set<string>();
    const blocked = new Set(input.historyUrls ?? []);
    const results = [
      ...batches.flatMap((b) =>
        b.search.results.filter(
          (r) => !isMarketplaceUrl(r.url!) || MARKETPLACE_SOURCES.has(b.source),
        ),
      ),
      ...reachResults,
    ]
      .filter((r) => r.url && !seen.has(r.url) && seen.add(r.url))
      .filter((r) => !blocked.has(r.url!))
      .slice(0, 250);
    if (results.length === 0)
      return {
        leads: [],
        usage: { firecrawlCredits, aiTokens: 0, aiProvider: "-" },
        error: "No new posts found. Try broader keywords or other sources.",
      };

    const material = results
      .map(
        (r, i) =>
          `### [${i}] ${r.title ?? ""}\nURL: ${r.url}\n${
            r.publishedAt ? `Posted: ${r.publishedAt}\n` : ""
          }${(r.markdown ?? r.description ?? "").slice(0, 1200)}`,
      )
      .join("\n\n");

    const recencyRule = (() => {
      const w = input.weights?.recency ?? 0.25;
      const months = w >= 0.5 ? 3 : w >= 0.25 ? 6 : 12;
      return ` Only include posts that look recent when a post date is visible or implied (roughly within the last ${months} months). If no date or age is visible, do NOT penalize for missing dates; only drop posts that are clearly dated years ago. Penalize older posts modestly and boost recent ones.`;
    })();

    const instructions = `You help a freelancer/agency find clients. From the scraped pages, keep ONLY posts where a person or company is asking for help/hiring for work related to the user's service. For each, extract client details, their need, budget/timeline if stated, the competition (e.g. how many replies/other providers, alternatives they mention, market saturation), a 0-100 fit score, a short personalised outreach message (under 120 words, specific to their post, no fluff), and 2 concise follow-up messages for that outreach (a 2-day reminder and a 5-day nudge, each under 60 words, no fluff). Return EVERY qualifying post — do not limit the count; include borderline matches with fitScore >= 40. clientName must be the real person's or company's name as shown in the post; if no name is visible, set clientName to exactly 'Not stated'. Never invent names or contact details; use 'Not stated' for other unknown fields. country is the client's country (full English name) if stated or clearly implied, else 'Unknown'.${weightsClause(input.weights)}${recencyRule}`;
    const prompt = `My service: ${input.service}\nExtra keywords: ${input.keywords || "none"}\nPreferred client country: ${input.country || "any"}\n\nPages:\n${material}`;

    let text: string;
    let aiTokens = 0;
    let aiProvider = "lovable";
    try {
      const inceptionKey = envVar("INCEPTION_API_KEY");
      if (inceptionKey) {
        const out = await analyzeWithInception({ key: inceptionKey, system: instructions, prompt });
        text = out.text;
        aiTokens = out.tokens;
        aiProvider = "inception";
      } else {
        const stream = await streamResponse({
          model: "openai/gpt-6-astra",
          instructions,
          input: [{ role: "user", content: prompt }],
          text: {
            format: {
              type: "json_schema",
              name: "leads",
              strict: true,
              schema: LEADS_SCHEMA,
            },
          },
        });
        text = "";
        for await (const ev of stream) {
          if (ev.type === "response.output_text.delta") text += ev.delta;
        }
        aiTokens = Math.ceil(text.length / 4);
      }
    } catch (e) {
      console.error("AI analysis failed", e);
      return {
        leads: [],
        usage: { firecrawlCredits, aiTokens: 0, aiProvider },
        error:
          "Found posts, but the analysis step failed (your AI API key or credits may be invalid). Please try again.",
      };
    }
    try {
      const parsed = JSON.parse(text) as { leads: Lead[] };
      if (parsed.leads.length === 0)
        return {
          leads: [],
          usage: { firecrawlCredits, aiTokens, aiProvider },
          error: "No matching posts found this time. Try different keywords.",
        };
      const leads = parsed.leads
        .filter((l) => l.url && !blocked.has(l.url))
        .sort((a, b) => b.fitScore - a.fitScore);
      return { leads, usage: { firecrawlCredits, aiTokens, aiProvider } };
    } catch {
      return {
        leads: [],
        usage: { firecrawlCredits, aiTokens, aiProvider },
        error: "Could not read the analysis. Please try again.",
      };
    }
  };

  const shouldRetry = (r: SearchResult) =>
    r.leads.length === 0 &&
    (String(r.error).includes("No new posts") || String(r.error).includes("No matching posts"));

  const first = await runPass("sx-primary");
  if (first.leads.length > 0 || !shouldRetry(first)) return first;
  const second = await runPass("sx-alt");
  if (second.leads.length > 0 || !shouldRetry(second)) return second;
  return runPass("cloud");
}
