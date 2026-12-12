import { redirect } from "next/navigation";
import { ipStep } from "@/components/phase4/interview-prep/content";

/** Earlier route of Step 3 (UX spec Rev 4 §2). Kept so old links work; the step now lives at /ai-tool. */
export default function InterviewPrepPromptRedirect() {
  redirect(ipStep("ai_tool").href);
}
