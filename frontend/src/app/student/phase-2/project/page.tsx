"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { ArrowDown, ArrowUp, Archive, Plus, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { Phase2Page, ReadOnlyNotice, useSelectedProject } from "@/components/phase2/shared";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field, FormError } from "@/components/shared/form";
import { SectionCard } from "@/components/shared/page-header";
import { LoadingSkeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api/client";
import {
  useAddMilestone,
  useArchiveProject,
  useCreateProject,
  useDeleteMilestone,
  useEditMilestone,
  useEditProject,
  useProject,
  useProjects,
  type Milestone,
  type Phase2Overview,
  type Project,
} from "@/lib/api/phase2";
import { formatDate } from "@/lib/format";

function ChipsInput({
  id,
  label,
  values,
  onChange,
  suggestions = [],
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const v = raw.trim();
    if (!v || values.some((x) => x.toLowerCase() === v.toLowerCase()) || values.length >= 20) return;
    onChange([...values, v]);
    setDraft("");
  };
  const unused = suggestions.filter((s) => !values.some((v) => v.toLowerCase() === s.toLowerCase()));
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-surface-tint px-2.5 py-0.5 text-xs">
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
              <X aria-hidden="true" className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft}
          maxLength={60}
          placeholder="Type and press Enter"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            }
          }}
        />
        <Button type="button" variant="outline" onClick={() => add(draft)}>
          Add
        </Button>
      </div>
      {unused.length ? (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Suggestions:
          {unused.map((s) => (
            <button key={s} type="button" className="rounded-full border px-2 py-0.5 hover:border-primary" onClick={() => add(s)}>
              + {s}
            </button>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function ProjectForm({ data, project }: { data: Phase2Overview; project: Project | null }) {
  const s = data.suggestions;
  const [v, setV] = useState({
    target_role: project?.target_role ?? s.preferred_role?.title ?? "",
    title: project?.title ?? "",
    problem_statement: project?.problem_statement ?? "",
    industry: project?.industry ?? "",
    dataset_source: project?.dataset_source ?? "",
    skills: project?.skills ?? s.core_skills,
    tools: project?.tools ?? [],
    started_on: project?.started_on ?? data.today,
    target_end_on: project?.target_end_on ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const create = useCreateProject();
  const edit = useEditProject();
  const pending = create.isPending || edit.isPending;
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (v.target_role.trim().length < 2 || v.title.trim().length < 3) {
      setError("Enter the role you are preparing for and a project title (at least 3 characters).");
      return;
    }
    const body = {
      ...v,
      problem_statement: v.problem_statement || null,
      industry: v.industry || null,
      dataset_source: v.dataset_source || null,
      target_end_on: v.target_end_on || null,
    };
    const done = { onSuccess: () => toast.success(project ? "Project saved." : "Project created."), onError: (err: unknown) => setError(errorMessage(err)) };
    if (project) edit.mutate({ id: project.id, ...body }, done);
    else
      create.mutate(
        {
          ...body,
          // Linked only when the student keeps the Phase 1 role; any other role is fine.
          source_role_id:
            s.preferred_role && v.target_role.trim().toLowerCase() === s.preferred_role.title.toLowerCase()
              ? s.preferred_role.id
              : null,
        },
        done,
      );
  }

  return (
    <SectionCard
      title={project ? "Project details" : "Set up your project"}
      description={
        s.preferred_role && !project
          ? `Prefilled from Phase 1 (${s.preferred_role.title}). Change anything: the choice is yours.`
          : "Describe the industry simulation project you will carry out."
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="target_role" label="Target role" required>
            {(p) => <Input {...p} value={v.target_role} maxLength={150} onChange={(e) => set({ target_role: e.target.value })} />}
          </Field>
          <Field id="title" label="Project title" required>
            {(p) => <Input {...p} value={v.title} maxLength={150} onChange={(e) => set({ title: e.target.value })} />}
          </Field>
        </div>
        <Field id="problem" label="Problem statement" hint="What question or business problem will your project answer?">
          {(p) => (
            <Textarea {...p} rows={3} maxLength={4000} value={v.problem_statement} onChange={(e) => set({ problem_statement: e.target.value })} />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="industry" label="Industry or domain">
            {(p) => <Input {...p} value={v.industry} maxLength={100} placeholder="e.g. Retail" onChange={(e) => set({ industry: e.target.value })} />}
          </Field>
          <Field id="dataset" label="Dataset or data source">
            {(p) => (
              <Input {...p} value={v.dataset_source} maxLength={1000} placeholder="e.g. Public dataset or self-generated" onChange={(e) => set({ dataset_source: e.target.value })} />
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <ChipsInput id="skills" label="Skills" values={v.skills} onChange={(skills) => set({ skills })} suggestions={s.core_skills} />
          <ChipsInput id="tools" label="Tools" values={v.tools} onChange={(tools) => set({ tools })} suggestions={s.tools} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="start" label="Start date" required>
            {(p) => <Input {...p} type="date" value={v.started_on} onChange={(e) => set({ started_on: e.target.value })} />}
          </Field>
          <Field id="end" label="Target end date" hint="Optional">
            {(p) => <Input {...p} type="date" value={v.target_end_on} onChange={(e) => set({ target_end_on: e.target.value })} />}
          </Field>
        </div>
        <FormError message={error} />
        <Button type="submit" size="lg" disabled={pending}>
          {project ? "Save project" : "Create project"}
        </Button>
      </form>
    </SectionCard>
  );
}

function Milestones({ projectId, items, readOnly }: { projectId: string; items: Milestone[]; readOnly: boolean }) {
  const add = useAddMilestone();
  const edit = useEditMilestone();
  const remove = useDeleteMilestone();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const fail = (e: unknown) => toast.error(errorMessage(e));
  return (
    <SectionCard
      title="Milestones"
      description="The steps of your project workflow. You decide the steps and mark each one complete yourself."
    >
      {items.length === 0 ? <p className="mb-3 text-sm text-muted-foreground">No milestones yet.</p> : null}
      <ol className="space-y-2">
        {items.map((m, i) => (
          <li key={m.id} className={cn("flex flex-wrap items-center gap-2 rounded-xl border bg-white px-4 py-3 shadow-card transition-[border-color,box-shadow] duration-150 hover:border-primary/30 hover:shadow-card-hover", m.completed && "border-mint-strong/20 bg-mint/70")}>
            <Checkbox
              aria-label={`Mark "${m.title}" complete`}
              checked={m.completed}
              disabled={readOnly || edit.isPending}
              onCheckedChange={(c) => edit.mutate({ id: m.id, completed: c === true }, { onError: fail })}
            />
            <span className="w-5 text-xs text-muted-foreground">{m.position}</span>
            {editing === m.id ? (
              <form
                className="flex flex-1 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  edit.mutate({ id: m.id, title: draft }, { onSuccess: () => setEditing(null), onError: fail });
                }}
              >
                <Input aria-label="Milestone title" value={draft} maxLength={150} onChange={(e) => setDraft(e.target.value)} />
                <Button size="sm" type="submit">
                  Save
                </Button>
              </form>
            ) : (
              <button
                type="button"
                className="flex-1 text-left text-sm font-medium disabled:cursor-default"
                disabled={readOnly}
                onClick={() => {
                  setEditing(m.id);
                  setDraft(m.title);
                }}
              >
                {m.title}
              </button>
            )}
            {m.due_on ? <span className="text-xs text-muted-foreground">due {formatDate(m.due_on)}</span> : null}
            {!readOnly ? (
              <span className="flex gap-1">
                <Button size="icon" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => edit.mutate({ id: m.id, position: m.position - 1 }, { onError: fail })}>
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button size="icon" variant="ghost" aria-label="Move down" disabled={i === items.length - 1} onClick={() => edit.mutate({ id: m.id, position: m.position + 1 }, { onError: fail })}>
                  <ArrowDown aria-hidden="true" />
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button size="icon" variant="ghost" aria-label={`Remove ${m.title}`}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  }
                  title="Remove this milestone?"
                  description="Tasks and evidence linked to it are kept, just no longer linked."
                  confirmLabel="Remove"
                  destructive
                  onConfirm={() => remove.mutateAsync(m.id).catch(fail)}
                />
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      {!readOnly ? (
        <form
          className="mt-3 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            add.mutate(
              { projectId, title, due_on: due || null },
              { onSuccess: () => { setTitle(""); setDue(""); }, onError: fail },
            );
          }}
        >
          <Input aria-label="New milestone title" placeholder="New milestone, e.g. SQL analysis" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
          <Input aria-label="Due date (optional)" type="date" className="sm:w-44" value={due} onChange={(e) => setDue(e.target.value)} />
          <Button type="submit" variant="outline" disabled={add.isPending}>
            <Plus aria-hidden="true" /> Add milestone
          </Button>
        </form>
      ) : null}
    </SectionCard>
  );
}

function PastProjects({ activeId }: { activeId: string | null }) {
  const projects = useProjects();
  const past = (projects.data?.items ?? []).filter((p) => p.id !== activeId);
  if (!past.length) return null;
  return (
    <SectionCard title="Past projects" description="Archived projects keep their tasks, completion history and evidence.">
      <ul id="past" className="space-y-2">
        {past.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 rounded-xl border bg-white px-4 py-3 text-sm shadow-card">
            <span>
              <span className="font-medium">{p.title}</span>{" "}
              <span className="text-muted-foreground">· archived {formatDate(p.archived_at)}</span>
            </span>
            <Button asChild variant="outline" size="sm">
              <Link href={`/student/phase-2/progress?project=${p.id}`}>View</Link>
            </Button>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function Content({ data }: { data: Phase2Overview }) {
  const { projectId, viewingArchived } = useSelectedProject(data);
  const bundle = useProject(projectId);
  const archive = useArchiveProject();
  const router = useRouter();
  if (!projectId) {
    return (
      <div className="space-y-5">
        <ProjectForm data={data} project={null} />
        <PastProjects activeId={null} />
      </div>
    );
  }
  if (bundle.isPending) return <LoadingSkeleton variant="page" />;
  if (!bundle.data) return null;
  const readOnly = bundle.data.project.status === "archived";
  return (
    <div className="space-y-5">
      {viewingArchived || readOnly ? <ReadOnlyNotice /> : null}
      {readOnly ? (
        <SectionCard title={bundle.data.project.title} description={bundle.data.project.target_role}>
          <p className="text-sm text-muted-foreground">{bundle.data.project.problem_statement ?? "No problem statement."}</p>
        </SectionCard>
      ) : (
        <ProjectForm key={bundle.data.project.id} data={data} project={bundle.data.project} />
      )}
      <Milestones projectId={projectId} items={bundle.data.milestones} readOnly={readOnly} />
      {!readOnly ? (
        <SectionCard title="Start a different project">
          <p className="mb-3 text-sm text-muted-foreground">
            Archiving keeps this project&apos;s milestones, tasks, completion history and evidence (read-only). You can then set up
            a new project.
          </p>
          <ConfirmDialog
            trigger={
              <Button variant="outline">
                <Archive aria-hidden="true" /> Archive project
              </Button>
            }
            title="Archive this project?"
            description="Everything is kept, read-only. Your daily, weekly and quarterly tasks stop recurring for this project."
            confirmLabel="Archive project"
            onConfirm={() =>
              archive.mutateAsync(projectId).then(
                () => {
                  toast.success("Project archived. You can now set up a new project.");
                  router.replace("/student/phase-2/project");
                },
                (e: unknown) => toast.error(errorMessage(e)),
              )
            }
          />
        </SectionCard>
      ) : null}
      <PastProjects activeId={data.active?.project.id ?? null} />
    </div>
  );
}

export default function Phase2ProjectPage() {
  return (
    <Phase2Page title="Project" description="Define your own industry simulation project and its milestones.">
      {(data) => <Content data={data} />}
    </Phase2Page>
  );
}
