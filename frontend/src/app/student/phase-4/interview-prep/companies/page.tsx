"use client";

import { ipStep } from "@/components/phase4/interview-prep/content";
import { ABOUT_SECTION, Block, InterviewPrepPage, ListingsBrowser, Note, Phase1Snapshot, StepFooter, StepIntro, StepLayout } from "@/components/phase4/interview-prep/ui";

const EXPLORE = [
  { title: "Explore the companies", detail: "Look through the companies you researched for each of your Phase 1 roles." },
  { title: "Review the job opportunities", detail: "Compare the listings: the job title, the duties and where the job is." },
  { title: "Identify suitable roles", detail: "Pick the roles that match your skills, starting with your preferred role." },
  { title: "Read the job description and required skills", detail: "Note the key skills and tools each listing asks for, and where you are strong or need work." },
  { title: "Use those details for your preparation", detail: "Choose \"Use this job as my target\" above, or copy the job description into Step 1, so the AI tool can generate questions for that exact job." },
  { title: "Apply through the employer's own route", detail: "When you are ready, apply on the employer's careers page or the job site where you found the listing (Step 7)." },
] as const;

/** "On this page" (UX-M7): the step's own sections, in page order. */
const SECTIONS = [ABOUT_SECTION, { id: "listings", label: "Companies and job opportunities" }, { id: "how", label: "How to explore" }, { id: "phase1", label: "Your Phase 1 Core Skills research" }];

function Companies() {
  return (
    <StepLayout sections={SECTIONS}>
      <StepIntro step="companies" />
      <div className="space-y-12">
        <Block
          id="listings"
          title="Companies and job opportunities"
          description="The real listings from your validated Phase 1 PDF: company, job title, required skills and job description. Choose one to prepare for."
        >
          <ListingsBrowser canUse />
        </Block>
        <Block id="how" title="How to explore" description="Work through your Phase 1 listings in this order.">
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {EXPLORE.map((e, i) => (
              <li key={e.title} className="flex min-w-0 gap-3 rounded-2xl border bg-white p-4 shadow-card">
                <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">{e.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{e.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </Block>
        <Block id="phase1" title="Your Phase 1 Core Skills research" description="Your preferred role, core skills and the number of companies and listings you researched.">
          <Phase1Snapshot heading="Your Phase 1 Core Skills research" />
        </Block>
        <Note>
          These are the listings you researched yourself in Phase 1. Technetics does not add companies or jobs, and does not apply for you. Your Phase 1 listings do not include application links, so
          apply through the employer&apos;s own careers page or the job site where you found each one.
        </Note>
      </div>
      <StepFooter step="companies" />
    </StepLayout>
  );
}

export default function InterviewPrepCompaniesPage() {
  const s = ipStep("companies");
  return (
    <InterviewPrepPage title={s.title} description="Section B of Phase 4 · Interview Preparation">
      {() => <Companies />}
    </InterviewPrepPage>
  );
}
