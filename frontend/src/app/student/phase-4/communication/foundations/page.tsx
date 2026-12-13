"use client";

import { StepLayout } from "@/components/phase4/learning";
import { Phase4Page } from "@/components/phase4/shared";
import { Professional } from "./professional";
import { Speaking } from "./speaking";

/**
 * Step A3 combines two existing modules on one page, unchanged: Speaking Practice (#speaking)
 * and Professional Communication (#professional). Both stay separate requirements on the server.
 * The old /speaking and /professional links land on these anchors.
 */
export default function Phase4FoundationsPage() {
  return (
    <Phase4Page
      section="communication"
      title="Communication Foundations"
      description="Fluency, clear pronunciation, voice, calm delivery and professional communication. Speaking practice uses a timer, and you can record yourself: recordings stay in this browser and are never uploaded."
    >
      {(data) => (
        <StepLayout
          data={data}
          step="foundations"
          work={[
            { id: "speaking", title: "Speaking Practice", description: "Rehearse aloud with the timer, then log the session with an honest self-rating.", node: <Speaking data={data} /> },
            { id: "professional", title: "Professional Communication", description: "Five lessons with examples, then four messages to rewrite.", node: <Professional data={data} /> },
          ]}
        />
      )}
    </Phase4Page>
  );
}
