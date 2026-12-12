import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import type { SavedSearch } from "@/lib/lead-store";

type Schedule = SavedSearch["schedule"];

const SCHEDULE_LABEL: Record<Schedule, string> = {
  off: "Off",
  daily: "Daily",
  weekly: "Weekly",
};

export function SearchManager({
  searches,
  current,
  onRun,
  onDelete,
  onSchedule,
  onSaveCurrent,
}: {
  searches: SavedSearch[];
  current: { service: string; keywords: string; sources: string[]; country: string };
  onRun: (s: SavedSearch) => void;
  onDelete: (id: string) => void;
  onSchedule: (id: string, schedule: Schedule) => void;
  onSaveCurrent: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const hasCurrent = useMemo(() => current.service.trim().length >= 2, [current.service]);

  return (
    <div className="grid gap-3 rounded-2xl border bg-card p-4">
      <div className="text-sm font-semibold">Saved searches</div>
      <div className="flex gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name this search…"
          maxLength={40}
          className="h-9"
        />
        <Button
          type="button"
          size="sm"
          disabled={!hasCurrent || !name.trim()}
          onClick={() => {
            onSaveCurrent(name.trim());
            setName("");
            toast.success("Search saved");
          }}
        >
          Save
        </Button>
      </div>
      {searches.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Save searches to re-run them in one click — and schedule automatic scans while this tab is
          open.
        </p>
      ) : (
        <ul className="grid gap-2">
          {searches.map((s) => (
            <li key={s.id} className="rounded-xl border bg-background/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onRun(s)}
                  className="min-w-0 truncate text-left text-sm font-semibold text-primary hover:underline"
                  title={`Run: ${s.service}`}
                >
                  {s.name}
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  <select
                    value={s.schedule}
                    onChange={(e) => onSchedule(s.id, e.target.value as Schedule)}
                    className="rounded-md border bg-card px-1.5 py-1 text-[11px] font-medium"
                    title="Auto-scan schedule (works while this tab is open)"
                  >
                    {(Object.keys(SCHEDULE_LABEL) as Schedule[]).map((k) => (
                      <option key={k} value={k}>
                        {SCHEDULE_LABEL[k]}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onRun(s)}
                    className="h-7 px-2 text-xs"
                  >
                    Run
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onDelete(s.id)}
                    className="h-7 px-2 text-xs text-destructive"
                  >
                    ✕
                  </Button>
                </div>
              </div>
              <p className="mt-1 truncate text-[11px] text-muted-foreground">
                {s.service} · {s.sources.join(", ") || "web"} · {s.country || "worldwide"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
