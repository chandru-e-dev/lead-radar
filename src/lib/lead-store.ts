import type { Lead } from "./leads.server";

export type LeadStatus = "new" | "contacted" | "replied" | "won" | "lost";
export const LEAD_STATUSES: LeadStatus[] = ["new", "contacted", "replied", "won", "lost"];

export type SavedSearch = {
  id: string;
  name: string;
  service: string;
  keywords: string;
  sources: string[];
  country: string;
  schedule: "off" | "daily" | "weekly";
  createdAt: number;
};

export type LeadState = {
  status: LeadStatus;
  notes: string;
  contactedAt?: string;
  updatedAt: number;
};

const SEARCHES_KEY = "leadradar.savedSearches";
const LEADS_KEY = "leadradar.leads";
const SEEN_KEY = "leadradar.seenUrls";

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable — ignore */
  }
}

export function getSavedSearches(): SavedSearch[] {
  return readJSON<SavedSearch[]>(SEARCHES_KEY, []);
}

export function saveSearch(search: Omit<SavedSearch, "id" | "createdAt">): SavedSearch {
  const searches = getSavedSearches();
  const saved: SavedSearch = {
    ...search,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
  };
  writeJSON(SEARCHES_KEY, [saved, ...searches]);
  return saved;
}

export function updateSearch(id: string, patch: Partial<Omit<SavedSearch, "id">>): void {
  writeJSON(
    SEARCHES_KEY,
    getSavedSearches().map((s) => (s.id === id ? { ...s, ...patch } : s)),
  );
}

export function deleteSearch(id: string): void {
  writeJSON(
    SEARCHES_KEY,
    getSavedSearches().filter((s) => s.id !== id),
  );
}

export function getLeadState(url: string): LeadState {
  return (
    readJSON<Record<string, LeadState>>(LEADS_KEY, {})[url] ?? {
      status: "new",
      notes: "",
      updatedAt: 0,
    }
  );
}

export function setLeadState(url: string, patch: Partial<Omit<LeadState, "updatedAt">>): LeadState {
  const all = readJSON<Record<string, LeadState>>(LEADS_KEY, {});
  const next: LeadState = { ...getLeadState(url), ...patch, updatedAt: Date.now() };
  all[url] = next;
  writeJSON(LEADS_KEY, all);
  return next;
}

export function getAllLeadStates(): Record<string, LeadState> {
  return readJSON<Record<string, LeadState>>(LEADS_KEY, {});
}

export function getSeenUrls(): Set<string> {
  return new Set(readJSON<string[]>(SEEN_KEY, []));
}

export function recordSeenUrls(urls: string[]): void {
  const seen = getSeenUrls();
  for (const u of urls) seen.add(u);
  writeJSON(SEEN_KEY, [...seen]);
}

export function parseBudgetUsd(text: string): number | null {
  const match = text.match(/\$\s?([\d,]+(?:\.\d+)?)\s?[kKmM]?/);
  if (!match) return null;
  const raw = match[1]!.replace(/,/g, "");
  let value = Number(raw);
  if (Number.isNaN(value)) return null;
  const suffix = match[0].match(/[kK]$/) ? 1000 : match[0].match(/[mM]$/) ? 1_000_000 : 1;
  value *= suffix;
  return value;
}

export function leadsToCsv(leads: Lead[]): string {
  const esc = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
  const header = [
    "clientName",
    "title",
    "url",
    "source",
    "country",
    "fitScore",
    "need",
    "clientDetails",
    "budgetOrTimeline",
    "competition",
    "suggestedMessage",
    "followUp1",
    "followUp2",
    "status",
    "notes",
  ];
  const rows = leads.map((l) => {
    const st = getLeadState(l.url);
    return [
      esc(l.clientName),
      esc(l.title),
      esc(l.url),
      esc(l.source),
      esc(l.country),
      String(l.fitScore),
      esc(l.need),
      esc(l.clientDetails),
      esc(l.budgetOrTimeline),
      esc(l.competition),
      esc(l.suggestedMessage),
      esc(l.followUps?.[0] ?? ""),
      esc(l.followUps?.[1] ?? ""),
      esc(st.status),
      esc(st.notes),
    ].join(",");
  });
  return [header.join(","), ...rows].join("\n");
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
