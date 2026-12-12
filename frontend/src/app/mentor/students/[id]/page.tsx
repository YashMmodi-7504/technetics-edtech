"use client";

import { useParams } from "next/navigation";
import { Student360 } from "@/components/staff/student-360";

export default function MentorStudentPage() {
  const { id } = useParams<{ id: string }>();
  return <Student360 id={id} back={{ href: "/mentor/students", label: "My students" }} />;
}
