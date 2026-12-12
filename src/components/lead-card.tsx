import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type { Lead } from "@/lib/leads.server";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/lead-store";

const STATUS_META: Record<LeadStatus, { label: string; badge: string }> = {
  new: { label: "New", badge: "bg-blue-500/15 text-blue-400 border-blue-500/30" },
  contacted: { label: "Contacted", badge: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  replied: { label: "Replied", badge: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  won: { label: "Won", badge: "bg-green-600/20 text-green-400 border-green-500/40" },
  lost: { label: "Lost", badge: "bg-muted text-muted-foreground border-border" },
};

function initialsOf(name: string): string {
  if (!name.trim() || name === "Not stated") return "?";
  return name
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function LeadCard({
  lead,
  status,
  onChangeStatus,
  onChangeNotes,
}: {
  lead: Lead;
  status: LeadStatus;
  onChangeStatus: (status: LeadStatus) => void;
  onChangeNotes: (notes: string) => void;
}) {
  const [openMsg, setOpenMsg] = useState(false);
  const [openFu, setOpenFu] = useState(false);
  const [draftNotes, setDraftNotes] = useState("");
  const score = Math.round(lead.fitScore);
  const meta = STATUS_META[status];

  return (
    <article className="rounded-2xl border bg-card p-5 transition-shadow hover:shadow-elegant">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4">
        <div className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold text-accent-foreground">
          {initialsOf(lead.clientName)}
        </div>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold">{lead.clientName}</h2>
          <a
            href={lead.url}
            target="_blank"
            rel="noreferrer"
            className="block truncate text-sm text-primary hover:underline"
          >
            {lead.title || lead.url}
          </a>
        </div>
        <div className="shrink-0 text-right">
          <div className={`text-2xl font-black ${score >= 80 ? "text-primary" : ""}`}>{score}</div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">fit</div>
        </div>
      </div>
      <p className="mt-2 font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
        {lead.source} · {lead.country || "Unknown"}
      </p>
      <dl className="mt-4 grid gap-4 text-sm md:grid-cols-2">
        <Field label="What they need" value={lead.need} />
        <Field label="Client details" value={lead.clientDetails} />
        <Field label="Budget / timeline" value={lead.budgetOrTimeline} />
        <Field label="Competition" value={lead.competition} />
      </dl>

      <div className="mt-4 grid gap-3 rounded-xl bg-muted/60 p-4 sm:grid-cols-[180px_minmax(0,1fr)]">
        <label className="grid gap-1.5 text-xs font-semibold text-muted-foreground">
          Status
          <select
            value={status}
            onChange={(e) => onChangeStatus(e.target.value as LeadStatus)}
            className="rounded-lg border bg-card px-2.5 py-1.5 text-sm font-medium text-foreground"
          >
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_META[s].label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-xs font-semibold text-muted-foreground">
          Notes
          <textarea
            rows={2}
            value={draftNotes}
            onChange={(e) => {
              setDraftNotes(e.target.value);
              onChangeNotes(e.target.value);
            }}
            placeholder="Phone number, reply details, next step…"
            className="resize-y rounded-lg border bg-card px-2.5 py-1.5 text-sm text-foreground"
          />
        </label>
      </div>

      {lead.followUps && lead.followUps.length > 0 && (
        <div className="mt-4">
          <button
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            onClick={() => setOpenFu((o) => !o)}
          >
            {openFu ? "▾" : "▸"} Follow-ups ({lead.followUps.length})
          </button>
          {openFu && (
            <div className="mt-2 grid gap-2">
              {lead.followUps.map((f, i) => (
                <div
                  key={i}
                  className="flex items-start justify-between gap-2 rounded-lg bg-background p-3 text-sm"
                >
                  <span className="whitespace-pre-line text-muted-foreground">{f}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(f);
                      toast.success(`Follow-up ${i + 1} copied`);
                    }}
                  >
                    Copy
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 rounded-xl bg-muted p-4">
        <div className="flex items-center justify-between gap-2">
          <button
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            onClick={() => setOpenMsg((o) => !o)}
          >
            {openMsg ? "▾" : "▸"} Message to send
          </button>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badge}`}
            >
              {meta.label}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(lead.suggestedMessage);
                toast.success("Copied");
              }}
            >
              Copy
            </Button>
          </div>
        </div>
        <p className={`mt-2 whitespace-pre-line text-sm ${openMsg ? "" : "line-clamp-2"}`}>
          {lead.suggestedMessage}
        </p>
      </div>
    </article>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1">{value}</dd>
    </div>
  );
}
