import { notFound } from "next/navigation";
import { interviewPrepOpen } from "@/lib/interview-prep-guard";

/** Every Interview Preparation route is a 404 while the release guard is closed. */
export default function InterviewPrepLayout({ children }: LayoutProps<"/student/phase-4/interview-prep">) {
  if (!interviewPrepOpen()) notFound();
  return children;
}
