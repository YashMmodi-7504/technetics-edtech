import { InterviewPrepIntegration } from "@/components/phase4/section-b";
import { interviewPrepOpen } from "@/lib/interview-prep-guard";

/**
 * Phase 4 frame. Evaluates the Interview Preparation release guard on the server and tells the
 * Phase 4 pages which Section B to show. Guard closed: "B · Interview Q&A", unchanged. Guard open
 * (local preview only until G7): "B · Interview Preparation".
 */
export default function Phase4Layout({ children }: LayoutProps<"/student/phase-4">) {
  return <InterviewPrepIntegration open={interviewPrepOpen()}>{children}</InterviewPrepIntegration>;
}
