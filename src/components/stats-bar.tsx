import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Lead } from "@/lib/leads.server";
import { LEAD_STATUSES, parseBudgetUsd, type LeadStatus, type LeadState } from "@/lib/lead-store";

const STATUS_PROB: Record<LeadStatus, number> = {
  new: 0.5,
  contacted: 0.7,
  replied: 0.85,
  won: 1,
  lost: 0,
};

const STATUS_COLOR: Record<LeadStatus, string> = {
  new: "var(--primary)",
  contacted: "#f59e0b",
  replied: "#10b981",
  won: "#22c55e",
  lost: "#6b7280",
};

export function StatsBar({
  leads,
  states,
  usage,
}: {
  leads: Lead[];
  states: Record<string, LeadState>;
  usage: { firecrawlCredits: number; aiTokens: number; aiProvider: string } | null;
}) {
  const total = leads.length;
  const avgFit = total ? Math.round(leads.reduce((s, l) => s + l.fitScore, 0) / total) : 0;
  const hot = leads.filter((l) => l.fitScore >= 80).length;
  const pipeline = leads.reduce((sum, l) => {
    const budget = parseBudgetUsd(l.budgetOrTimeline);
    if (budget == null) return sum;
    const prob = STATUS_PROB[states[l.url]?.status ?? "new"];
    return sum + budget * (l.fitScore / 100) * prob;
  }, 0);

  const chartData = LEAD_STATUSES.map((s) => ({
    name: s,
    count: leads.filter((l) => (states[l.url]?.status ?? "new") === s).length,
  }));

  return (
    <div className="rounded-2xl border bg-card p-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Leads found" value={String(total)} />
        <Stat label="Avg fit" value={String(avgFit)} />
        <Stat label="Strong fit (80+)" value={String(hot)} />
        <Stat
          label="Pipeline value"
          value={pipeline ? `$${Math.round(pipeline).toLocaleString()}` : "—"}
        />
      </div>
      {usage && usage.aiProvider !== "-" && (
        <p className="mt-3 text-[11px] text-muted-foreground">
          Last scan: {usage.firecrawlCredits} Firecrawl credits · {usage.aiTokens.toLocaleString()}{" "}
          AI tokens ({usage.aiProvider})
        </p>
      )}
      {total > 0 && (
        <div className="mt-4 h-28">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 4, right: 0, left: -28, bottom: 0 }}>
              <XAxis dataKey="name" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip cursor={{ fill: "var(--accent)" }} />
              <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                {chartData.map((d) => (
                  <Cell key={d.name} fill={STATUS_COLOR[d.name as LeadStatus]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-background/60 p-3.5">
      <div className="text-2xl font-black">{value}</div>
      <div className="mt-0.5 text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}
