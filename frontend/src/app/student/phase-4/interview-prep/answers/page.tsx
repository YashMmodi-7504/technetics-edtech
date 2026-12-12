import { redirect } from "next/navigation";
import { ipStep } from "@/components/phase4/interview-prep/content";

/** Earlier route of Step 5 (UX spec Rev 4 §2). Kept so old links work; the step now lives at /prepare. */
export default function InterviewPrepAnswersRedirect() {
  redirect(ipStep("prepare").href);
}
