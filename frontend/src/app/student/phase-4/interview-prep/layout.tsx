import { notFound } from "next/navigation";
import { InterviewPrepSession } from "@/components/phase4/interview-prep/session";
import { interviewPrepOpen } from "@/lib/interview-prep-guard";

/**
 * Every Interview Preparation route is a 404 while the release guard is closed (O-5). When it is open
 * (local preview only), the steps share one in-memory session (`InterviewPrepSession`): nothing is
 * saved or sent, and it is lost on refresh.
 */
export default function InterviewPrepLayout({ children }: LayoutProps<"/student/phase-4/interview-prep">) {
  if (!interviewPrepOpen()) notFound();
  return <InterviewPrepSession>{children}</InterviewPrepSession>;
}
