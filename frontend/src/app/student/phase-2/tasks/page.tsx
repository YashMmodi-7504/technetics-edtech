"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { CheckCheck, History, SlidersHorizontal, Archive, ChevronLeft, ChevronRight, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Bar, Phase2Page, ReadOnlyNotice, StateBadge, pctLabel, useSelectedProject } from "@/components/phase2/shared";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { NativeSelect } from "@/components/shared/form";
import { SectionCard } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/api/client";
import {
  useAddTask,
  useArchiveTask,
  useDeleteTask,
  useEditTask,
  useHistory,
  usePeriod,
  useProject,
  useTasks,
  useTick,
  type Milestone,
  type Phase2Overview,
  type Task,
} from "@/lib/api/phase2";
import { CADENCES, CADENCE_LABEL, HISTORY_SPAN, PERIOD_NOUN, periodLabel, periodStart, shiftPeriod, type Cadence } from "@/lib/periods";

type View = "tick" | "manage" | "history";

function useParamsState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const cadence = (CADENCES.includes(params.get("cadence") as Cadence) ? params.get("cadence") : "daily") as Cadence;
  const view = (["tick", "manage", "history"].includes(params.get("view") ?? "") ? params.get("view") : "tick") as View;
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  return { cadence, view, period: params.get("period"), set };
}

function TickView({ projectId, cadence, today, readOnly, milestones }: {
  projectId: string; cadence: Cadence; today: string; readOnly: boolean; milestones: Milestone[];
}) {
  const { period: param, set } = useParamsState();
  const current = periodStart(cadence, today);
  const period = param ? periodStart(cadence, param) : current;
  const view = usePeriod(projectId, cadence, period);
  const tick = useTick();
  const isFuture = period > current;
  const milestoneTitle = (id: string | null) => milestones.find((m) => m.id === id)?.title;
  return (
    <SectionCard>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {/* Phones: the label shrinks and wraps between the arrows; from sm it keeps its fixed width. */}
        <div className="flex w-full min-w-0 items-center gap-1 sm:w-auto">
          <Button size="icon" variant="outline" className="shrink-0" aria-label={`Previous ${PERIOD_NOUN[cadence]}`} onClick={() => set({ period: shiftPeriod(cadence, period, -1) })}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <p className="min-w-0 flex-1 text-center font-heading text-base font-bold tracking-tight sm:min-w-52 sm:flex-none" aria-live="polite">
            {periodLabel(cadence, period)}
            {period === current ? <span className="ml-1 text-sm font-normal text-primary">(current)</span> : null}
          </p>
          <Button size="icon" variant="outline" className="shrink-0" aria-label={`Next ${PERIOD_NOUN[cadence]}`} onClick={() => set({ period: shiftPeriod(cadence, period, 1) })}>
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        {period !== current ? (
          <Button size="sm" variant="ghost" onClick={() => set({ period: null })}>
            Back to current {PERIOD_NOUN[cadence]}
          </Button>
        ) : null}
      </div>
      {view.isPending || !view.data ? (
        <LoadingSkeleton />
      ) : isFuture ? (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">This {PERIOD_NOUN[cadence]} hasn&apos;t started. Future periods can&apos;t be ticked.</p>
          <ul className="space-y-1 text-sm">
            {(view.data.upcoming ?? []).map((u) => (
              <li key={u.task_id} className="rounded-xl border border-dashed bg-white px-4 py-2.5 text-muted-foreground">{u.title}</li>
            ))}
          </ul>
        </div>
      ) : view.data.items.length === 0 ? (
        <EmptyState
          title={`No ${cadence} tasks for this ${PERIOD_NOUN[cadence]}`}
          description={readOnly ? undefined : "Add your own tasks under “Manage tasks”."}
        />
      ) : (
        <div className="space-y-3">
          <div>
            <p className="mb-1 text-sm font-medium">{pctLabel(view.data.done, view.data.expected, view.data.pct)} done</p>
            <Bar value={view.data.pct} label={`Completion for ${view.data.label}`} />
          </div>
          {period < current ? (
            <p className="text-xs text-muted-foreground">Past {PERIOD_NOUN[cadence]}: ticking now records it as “ticked late”. History is never overwritten.</p>
          ) : null}
          <ul className="space-y-2">
            {view.data.items.map((item) => {
              const done = item.state === "done" || item.state === "done_late";
              return (
                <li key={item.task_id} className={cn("flex flex-wrap items-center gap-3 rounded-xl border bg-white px-4 py-3 shadow-card transition-[border-color,box-shadow,background-color] duration-150 hover:border-primary/30 hover:shadow-card-hover", done && "border-mint-strong/20 bg-mint/70 hover:border-mint-strong/30")}>
                  <Checkbox
                    aria-label={`${item.title}: ${done ? "done" : "not done"} for ${view.data.label}`}
                    checked={done}
                    disabled={readOnly || item.archived || tick.isPending}
                    onCheckedChange={(c) =>
                      tick.mutate(
                        { taskId: item.task_id, period, done: c === true },
                        { onError: (e) => toast.error(errorMessage(e)) },
                      )
                    }
                  />
                  <span className="flex-1 text-sm font-medium">{item.title}</span>
                  {milestoneTitle(item.milestone_id) ? (
                    <span className="rounded-full border border-lavender-strong/15 bg-lavender px-2.5 py-0.5 text-xs font-medium text-lavender-strong">{milestoneTitle(item.milestone_id)}</span>
                  ) : null}
                  {item.archived ? <span className="text-xs text-muted-foreground">archived</span> : null}
                  <StateBadge state={item.state} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </SectionCard>
  );
}

function TaskRow({ task, milestones, readOnly }: { task: Task; milestones: Milestone[]; readOnly: boolean }) {
  const edit = useEditTask();
  const archive = useArchiveTask();
  const remove = useDeleteTask();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [milestone, setMilestone] = useState(task.milestone_id ?? "");
  const fail = (e: unknown) => toast.error(errorMessage(e));
  const r = task.rate;
  return (
    <li className="rounded-xl border bg-white px-4 py-3 shadow-card transition-shadow duration-150 hover:shadow-card-hover">
      {editing ? (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            edit.mutate({ id: task.id, title, milestone_id: milestone || null }, { onSuccess: () => setEditing(false), onError: fail });
          }}
        >
          <Input aria-label="Task title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          <NativeSelect aria-label="Milestone" value={milestone} onChange={(e) => setMilestone(e.target.value)} className="sm:w-56">
            <option value="">No milestone</option>
            {milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </NativeSelect>
          <Button type="submit" size="sm">Save</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex-1 text-sm font-medium">{task.title}</span>
          <span className="text-xs text-muted-foreground">
            {r.expected ? `${r.done} of ${r.expected} ${PERIOD_NOUN[task.cadence]}s` : "New"}
            {r.missed ? ` · ${r.missed} missed` : ""}
          </span>
          {!readOnly && !task.archived ? (
            <>
              <Button size="icon" variant="ghost" aria-label={`Edit ${task.title}`} onClick={() => setEditing(true)}>
                <Pencil aria-hidden="true" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => archive.mutate({ id: task.id }, { onSuccess: () => toast.success("Task archived. Its history is kept."), onError: fail })}>
                <Archive aria-hidden="true" /> Archive
              </Button>
            </>
          ) : null}
          {!readOnly && task.archived ? (
            <Button size="sm" variant="outline" onClick={() => archive.mutate({ id: task.id, restore: true }, { onError: fail })}>
              <RotateCcw aria-hidden="true" /> Restore
            </Button>
          ) : null}
          {!readOnly && !task.has_history ? (
            <ConfirmDialog
              trigger={
                <Button size="icon" variant="ghost" aria-label={`Delete ${task.title}`}>
                  <Trash2 aria-hidden="true" />
                </Button>
              }
              title="Delete this task?"
              description="It has never been ticked, so no history is lost."
              confirmLabel="Delete"
              destructive
              onConfirm={() => remove.mutateAsync(task.id).catch(fail)}
            />
          ) : null}
        </div>
      )}
    </li>
  );
}

function ManageView({ projectId, cadence, readOnly, milestones }: { projectId: string; cadence: Cadence; readOnly: boolean; milestones: Milestone[] }) {
  const tasks = useTasks(projectId);
  const add = useAddTask();
  const [title, setTitle] = useState("");
  const [milestone, setMilestone] = useState("");
  const list = (tasks.data?.items ?? []).filter((t) => t.cadence === cadence);
  const active = list.filter((t) => !t.archived);
  const archived = list.filter((t) => t.archived);
  return (
    <div className="space-y-5">
      <SectionCard
        title={`${CADENCE_LABEL[cadence]} tasks (${active.length} active)`}
        description={`You decide which ${cadence} tasks fit your project. Each is ticked separately every ${PERIOD_NOUN[cadence]}.`}
      >
        {tasks.isPending ? <LoadingSkeleton /> : null}
        {!readOnly ? (
          <form
            className="mb-4 flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim()) return;
              add.mutate(
                { projectId, cadence, title, milestone_id: milestone || null },
                { onSuccess: () => { setTitle(""); toast.success("Task added."); }, onError: (err) => toast.error(errorMessage(err)) },
              );
            }}
          >
            <Input aria-label={`New ${cadence} task`} placeholder={`New ${cadence} task`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            <NativeSelect aria-label="Link to milestone (optional)" value={milestone} onChange={(e) => setMilestone(e.target.value)} className="sm:w-56">
              <option value="">No milestone</option>
              {milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </NativeSelect>
            <Button type="submit" disabled={add.isPending}>
              <Plus aria-hidden="true" /> Add {cadence} task
            </Button>
          </form>
        ) : null}
        {active.length === 0 ? <p className="text-sm text-muted-foreground">No active {cadence} tasks.</p> : null}
        <ul className="space-y-2">
          {active.map((t) => <TaskRow key={t.id} task={t} milestones={milestones} readOnly={readOnly} />)}
        </ul>
      </SectionCard>
      {archived.length ? (
        <SectionCard title={`Archived ${cadence} tasks`} description="They no longer recur. Their completion history is kept; restoring resumes them from the current period.">
          <ul className="space-y-2">
            {archived.map((t) => <TaskRow key={t.id} task={t} milestones={milestones} readOnly={readOnly} />)}
          </ul>
        </SectionCard>
      ) : null}
    </div>
  );
}

function HistoryView({ projectId, cadence, today, readOnly }: { projectId: string; cadence: Cadence; today: string; readOnly: boolean }) {
  const to = periodStart(cadence, today);
  const from = shiftPeriod(cadence, to, -(HISTORY_SPAN[cadence] - 1));
  const history = useHistory(projectId, cadence, from, to);
  const tick = useTick();
  return (
    <SectionCard
      title={`History: last ${HISTORY_SPAN[cadence]} ${PERIOD_NOUN[cadence]}s`}
      description="Expected tasks per period, what was done and what was missed. Missed items can be marked done late; nothing is overwritten."
    >
      {history.isPending || !history.data ? (
        <LoadingSkeleton />
      ) : (
        <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground sm:hidden">Swipe sideways to see every column.</p>
        <div role="region" aria-label="Task history" tabIndex={0} className="overflow-x-auto rounded-xl border focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-surface-subtle text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Period</th>
                <th className="px-3 py-2 font-medium">Done</th>
                <th className="px-3 py-2 font-medium">Missed / not done</th>
              </tr>
            </thead>
            <tbody>
              {history.data.periods.map((p) => (
                <tr key={p.period_start} className="border-t align-top">
                  <td className="px-3 py-2 whitespace-nowrap">{p.label}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {pctLabel(p.done, p.expected, p.pct)}
                    {p.late ? <span className="block text-xs text-warning">{p.late} ticked late</span> : null}
                  </td>
                  <td className="px-3 py-2">
                    <ul className="space-y-1">
                      {p.items.filter((i) => i.state === "missed" || i.state === "pending").map((i) => (
                        <li key={i.task_id} className="flex flex-wrap items-center gap-2">
                          <span>{i.title}</span>
                          <StateBadge state={i.state} />
                          {!readOnly && !i.archived ? (
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={tick.isPending}
                              onClick={() =>
                                tick.mutate(
                                  { taskId: i.task_id, period: p.period_start, done: true },
                                  { onError: (e) => toast.error(errorMessage(e)) },
                                )
                              }
                            >
                              {i.state === "missed" ? "Mark done (late)" : "Mark done"}
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
      )}
    </SectionCard>
  );
}

function Content({ data }: { data: Phase2Overview }) {
  const { projectId, viewingArchived } = useSelectedProject(data);
  const bundle = useProject(projectId);
  const { cadence, view, set } = useParamsState();
  if (!projectId) {
    return <EmptyState title="Set up your project first" description="Tasks belong to your industry simulation project." />;
  }
  // Render controls only once the project's status (active or archived) is known.
  if (bundle.isPending || !bundle.data) return <LoadingSkeleton variant="page" />;
  const readOnly = bundle.data.project.status === "archived";
  const milestones = bundle.data.milestones;
  return (
    <div className="space-y-4">
      {viewingArchived || readOnly ? <ReadOnlyNotice /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Task category" className="flex gap-1 rounded-2xl border bg-white p-1.5 shadow-card">
          {CADENCES.map((c) => (
            <button
              key={c}
              role="tab"
              aria-selected={cadence === c}
              className={cn("h-9 rounded-[10px] px-4 text-[13.5px] font-semibold transition-[background-color,color,box-shadow] duration-200", cadence === c ? "bg-primary text-primary-foreground shadow-primary" : "text-muted-foreground hover:bg-surface-tint hover:text-primary")}
              onClick={() => set({ cadence: c, period: null })}
            >
              {CADENCE_LABEL[c]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Task view" className="grid w-full grid-cols-3 gap-1 rounded-2xl border bg-white p-1.5 shadow-card sm:flex sm:w-auto">
          {(["tick", "manage", "history"] as View[]).map((v) => {
            const Icon = v === "tick" ? CheckCheck : v === "manage" ? SlidersHorizontal : History;
            return (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                className={cn(
                  "flex min-h-9 items-center justify-center gap-1.5 rounded-[10px] px-2 py-1.5 text-center text-[13px] leading-tight font-semibold transition sm:px-3 sm:text-[13.5px] sm:whitespace-nowrap-[background-color,color] duration-200",
                  view === v ? "bg-primary-soft/70 text-primary" : "text-muted-foreground hover:bg-surface-tint hover:text-primary",
                )}
                onClick={() => set({ view: v === "tick" ? null : v })}
              >
                <Icon aria-hidden="true" className="hidden size-4 shrink-0 sm:block" />
                {v === "tick" ? "Tick off" : v === "manage" ? "Manage tasks" : "History & missed"}
              </button>
            );
          })}
        </div>
      </div>
      {view === "manage" ? (
        <ManageView projectId={projectId} cadence={cadence} readOnly={readOnly} milestones={milestones} />
      ) : view === "history" ? (
        <HistoryView projectId={projectId} cadence={cadence} today={data.today} readOnly={readOnly} />
      ) : (
        <TickView key={cadence} projectId={projectId} cadence={cadence} today={data.today} readOnly={readOnly} milestones={milestones} />
      )}
    </div>
  );
}

export default function Phase2TasksPage() {
  return (
    <Phase2Page title="Tasks" description="Your own recurring daily, weekly and quarterly tasks, ticked off once per period.">
      {(data) => <Content data={data} />}
    </Phase2Page>
  );
}
