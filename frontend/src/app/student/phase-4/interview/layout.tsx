import { redirect } from "next/navigation";
import { IP_BASE } from "@/components/phase4/interview-prep/content";
import { interviewPrepOpen } from "@/lib/interview-prep-guard";

/**
 * Section B entry point. While the release guard is closed this is the existing Interview Q&A page,
 * unchanged. When the guard is open, Section B is Interview Preparation, so this URL sends the student
 * there. No saved answers are touched: they stay in the database exactly as they are.
 */
export default function InterviewLayout({ children }: LayoutProps<"/student/phase-4/interview">) {
  if (interviewPrepOpen()) redirect(IP_BASE);
  return children;
}
