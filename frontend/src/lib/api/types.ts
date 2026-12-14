/**
 * Types for the frozen MVP API contract (documentation/16-mvp-api-contract.md, r1).
 * Keep these in sync with the contract. Do not add fields the contract does not define.
 */

// ---------- §1 Shared ----------
export type Role = "super_admin" | "admin" | "mentor" | "student";
export type PhaseStatus = "locked" | "in_progress" | "pending_review" | "changes_requested" | "completed";
export type PhaseNumber = 1 | 2 | 3 | 4;

export type ProvenanceKind =
  | "ai_generated"
  | "rule_based"
  | "verified_evidence"
  | "human_authored"
  | "draft_pending_review"
  | "mentor_approved";

export interface Provenance {
  /** One of ProvenanceKind; typed as string because the contract allows it. */
  kind: ProvenanceKind | (string & {});
  label: string;
}

export interface UserRef {
  id: string;
  full_name: string;
  role: Role;
}

export type UserStatus = "pending_verification" | "pending_guardian_consent" | "active" | "invited" | "suspended";
export type GuardianConsentStatus = null | "requested" | "granted" | "declined" | "expired" | "revoked";
/** Enrolment status (backend EnrolmentStatus). "completed" = all four phases done (Job Ready). */
export type AdmissionStatus = null | "applied" | "admitted" | "on_hold" | "rejected" | "completed" | "withdrawn";

export interface MeStudent {
  is_minor: boolean;
  guardian_consent_status: GuardianConsentStatus;
  onboarding_completed: boolean;
  admission_status: AdmissionStatus;
  /** "automatic": completing the profile opens Phase 1; "manual": an admin decides. */
  admission_mode: "automatic" | "manual";
  current_phase: null | PhaseNumber;
  mentor: UserRef | null;
}

export interface MeOut {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  status: UserStatus;
  student?: MeStudent;
}

export interface PhaseRequirement {
  code: string;
  title: string;
  met: boolean;
  current?: number;
  target?: number;
}

export interface PhaseProgress {
  phase_number: PhaseNumber;
  name: string;
  status: PhaseStatus;
  progress_pct: number;
  unlocked_at: string | null;
  due_at: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  requirements: PhaseRequirement[];
  allowed_actions: "submit"[];
  /** Decided by the server's phase access policy; never derive locks from `status`. */
  accessible?: boolean;
  access_policy?: "sequential" | "open";
}

export interface PhaseReviewOut {
  action: string;
  from_status: PhaseStatus | null;
  to_status: PhaseStatus;
  actor: UserRef | null;
  comment: string | null;
  created_at: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface Items<T> {
  items: T[];
}

export interface RubricCriterion {
  id: string;
  title: string;
  description: string;
  max_points: number;
  weight: number;
}

export type ReviewDecision = "accepted" | "changes_requested" | "rejected";

export interface ReviewScore {
  criterion_id: string;
  title: string;
  points: number;
  max_points: number;
  comment: string | null;
}

export interface ReviewOut {
  id: string;
  decision: ReviewDecision;
  score_pct: number;
  scores: ReviewScore[];
  feedback: string | null;
  strengths: string | null;
  improvements: string | null;
  reviewer: UserRef;
  finalized_at: string;
  provenance: Provenance;
}

export interface SubmissionLink {
  kind: string;
  url: string;
}

export interface FileOut {
  id: string;
  original_name: string;
  content_type: string;
  size_bytes: number;
  download_url: string;
}

export interface SubmissionOut {
  id: string;
  attempt_no: number;
  text_content: string | null;
  links: SubmissionLink[];
  files: FileOut[];
  submitted_at: string;
  is_late: boolean;
  review: ReviewOut | null;
}

/** Body shared by task submissions and assessment attempt submissions. */
export interface SubmissionIn {
  text_content?: string;
  links?: SubmissionLink[];
  file_ids?: string[];
}

export interface SkillRef {
  id: string;
  name: string;
  kind: string;
}

// ---------- §2 Auth ----------
export interface Consents {
  terms: boolean;
  privacy: boolean;
  ai_processing: boolean;
}

export interface GuardianIn {
  name: string;
  email: string;
  relationship: string;
}

export interface RegisterIn {
  email: string;
  password: string;
  full_name: string;
  mobile?: string;
  date_of_birth: string;
  guardian?: GuardianIn;
  consents: Consents;
}

export interface MessageOut {
  message: string;
}

export type ConsentScope = "platform" | "ai_processing" | "recordings";

export interface GuardianConsentRequest {
  student_first_name: string;
  status: string;
  expires_at: string;
  notice_version: string;
  scopes: ConsentScope[];
  purpose: "grant" | "revoke";
}

export interface GuardianConsentDecisionIn {
  decision: "grant" | "decline" | "revoke";
  guardian_name: string;
  relationship: string;
  declarations: { is_parent_or_guardian: true; is_adult: true };
  scopes: Record<ConsentScope, boolean>;
}

export interface InvitationOut {
  email: string;
  full_name: string;
  role: Role;
  requires_dob: boolean;
}

export interface AcceptInvitationIn {
  token: string;
  password: string;
  date_of_birth?: string;
  guardian?: GuardianIn;
  consents: Consents;
}

export interface SessionOut {
  id: string;
  user_agent: string;
  created_at: string;
  current: boolean;
}

// ---------- §3 Student ----------
export interface OnboardingOptions {
  qualifications: { code: string; label: string; specializations: string[] }[];
  career_interests: { code: string; label: string }[];
  sectors: { code: string; label: string }[];
  /** Inclusive range of graduation years the server accepts. */
  graduation_years: { min: number; max: number };
}

export interface Institution {
  id: string;
  name: string;
  city: string;
  state: string;
}

export interface StudentProfile {
  full_name: string;
  email: string;
  mobile: string | null;
  date_of_birth: string;
  institution: { id: string; name: string } | null;
  institution_name_other: string | null;
  qualification: string | null;
  specialization: string | null;
  passing_year: number | null;
  preferred_sector: string | null;
  career_interests: string[];
  career_interests_note: string | null;
  onboarding_step: number | null;
  onboarding_completed_at: string | null;
}

export interface StudentProfilePatch {
  mobile?: string | null;
  institution_id?: string | null;
  institution_name_other?: string | null;
  qualification?: string | null;
  specialization?: string | null;
  passing_year?: number | null;
  preferred_sector?: string | null;
  career_interests?: string[];
  career_interests_note?: string | null;
  onboarding_step?: number;
}

export interface StudentGuardianConsent {
  status: GuardianConsentStatus | string;
  guardian_email_masked: string;
  requested_at: string | null;
  scopes: Record<ConsentScope, boolean>;
}

export interface StudentDashboard {
  me: MeOut;
  phases: PhaseProgress[];
  next_action: { label: string; href: string };
  selected_role: { id: string; title: string } | null;
}

export interface RoleCard {
  id: string;
  title: string;
  summary: string;
  sector: string;
  core_skills: SkillRef[];
  market: { listings: number; organizations: number; analysis_published: boolean };
}

export interface SkillStat {
  skill_id: string;
  name: string;
  org_count: number;
  listing_count: number;
  pct: number;
}

export interface MarketAnalysis {
  version: number;
  published_at: string;
  listings_analyzed: number;
  organizations_covered: number;
  data_window_start: string;
  data_window_end: string;
  top_skills: SkillStat[];
  top_tools: SkillStat[];
  provenance: Provenance;
}

export interface RoleDetail extends RoleCard {
  description: string;
  eligibility_text: string;
  growth_path: string | null;
  industries: string[];
  content_provenance: Provenance;
  market_analysis: MarketAnalysis | null;
  selectable: boolean;
  not_selectable_reason: string | null;
}

export interface ListingPublic {
  id: string;
  organization: string;
  title: string;
  location: string | null;
  source_name: string;
  source_url: string;
  first_retrieved_at: string;
  skills: SkillRef[];
}

export type RunStatus = "queued" | "running" | "completed" | "failed";

export interface Recommendation {
  id: string;
  rank: number;
  fit_score: number;
  rationale: string;
  matching_factors: string[];
  gaps: string[];
  role: RoleCard;
}

export interface RecommendationRun {
  id: string;
  status: RunStatus;
  eligible_role_count: number;
  provenance: Provenance;
  recommendations: Recommendation[];
}

export interface CareerSelection {
  id: string;
  role: { id: string; title: string };
  status: string;
  selected_at: string;
}

export type RoadmapItemStatus = "not_started" | "in_progress" | "completed";

export interface RoadmapItem {
  id: string;
  item_type: "skill" | "tool" | "project" | "milestone";
  title: string;
  description: string | null;
  sequence: number;
  priority: "high" | "medium" | "low";
  target_week: number | null;
  phase_number: number | null;
  status: RoadmapItemStatus | string;
  skill: SkillRef | null;
  provenance: Provenance;
}

export interface Roadmap {
  id: string;
  status: "generating" | "draft" | "active";
  summary: string;
  provenance: Provenance;
  accepted_at: string | null;
  items: RoadmapItem[];
}

export interface Simulation {
  track: { id: string; title: string; description: string; provenance: Provenance };
  stages: { id: string; sequence: number; title: string }[];
  stats: { assigned: number; submitted: number; approved: number };
}

export type TaskCadence = "daily" | "weekly" | "monthly" | "capstone";
export type TaskStatus = "assigned" | "submitted" | "changes_requested" | "approved" | "rejected";

export interface TaskCard {
  id: string;
  title: string;
  cadence: TaskCadence;
  status: TaskStatus;
  due_at: string;
  score_pct: number | null;
}

export interface TaskDetail extends TaskCard {
  description: string;
  objective: string;
  instructions: string;
  expected_deliverable: string;
  deliverable_type: string;
  skills: SkillRef[];
  rubric: RubricCriterion[];
  submissions: SubmissionOut[];
  allowed_actions: "submit"[];
  provenance: Provenance;
}

export interface PortfolioTarget {
  skill: SkillRef;
  target: number;
  approved: number;
  submitted: number;
}

export interface ProjectCard {
  id: string;
  title: string;
  status: string;
  primary_skill: SkillRef;
  score_pct: number | null;
}

export interface Portfolio {
  targets: PortfolioTarget[];
  projects: ProjectCard[];
}

export interface ProjectIn {
  title: string;
  summary: string;
  problem_statement?: string;
  approach?: string;
  outcome?: string;
  primary_skill_id: string;
  skill_ids?: string[];
  repo_url?: string;
  live_url?: string;
}

export interface ProjectMedia {
  id: string;
  media_type: "screenshot" | "document" | string;
  caption: string | null;
  file: FileOut;
}

export interface Project extends ProjectIn {
  id: string;
  status: "draft" | "submitted" | "changes_requested" | "approved" | "rejected";
  media: ProjectMedia[];
  submissions: SubmissionOut[];
  allowed_actions: ("edit" | "submit" | "delete")[];
}

export interface AssessmentCard {
  id: string;
  title: string;
  assessment_type: string;
  status: "not_started" | "submitted" | "changes_requested" | "passed" | "failed";
  best_score_pct: number | null;
}

export interface CommunicationModuleCard {
  id: string;
  code: string;
  title: string;
  status: string;
  provenance: Provenance;
}

export interface CommunicationHome {
  modules: CommunicationModuleCard[];
  assessments: AssessmentCard[];
}

export interface CommunicationModule {
  id: string;
  title: string;
  content_md: string;
  provenance: Provenance;
  status: string;
}

export interface AttemptOut {
  id: string;
  attempt_no: number;
  status: "in_progress" | "submitted" | "evaluated";
  submitted_at: string | null;
  score_pct: number | null;
  passed: boolean | null;
  submission: SubmissionOut | null;
}

export interface AssessmentDetail {
  id: string;
  title: string;
  assessment_type: "written" | "presentation";
  instructions_md: string;
  rubric: RubricCriterion[];
  attempts: AttemptOut[];
  provenance: Provenance;
}

export interface FeedbackItem {
  subject_type: "task" | "project" | "assessment";
  subject_id: string;
  subject_title: string;
  decision: ReviewDecision | string;
  score_pct: number | null;
  feedback: string | null;
  reviewer: UserRef | null;
  finalized_at: string;
}

export type UploadPurpose = "submission" | "project_media";

export interface UploadIntent {
  file_id: string;
  upload_url: string;
  method: "PUT";
  headers: Record<string, string>;
}

// ---------- §4 Mentor & staff ----------
export interface MentorDashboard {
  students: number;
  pending_reviews: number;
  pending_phase_reviews: number;
}

export interface MentorStudentRow {
  student: UserRef;
  current_phase: number | null;
  phase_status: PhaseStatus | null;
  selected_role: string | null;
}

export interface PhaseReviewQueueItem {
  student: UserRef;
  phase_number: PhaseNumber;
  submitted_at: string;
  requirements_met: boolean;
}

export interface ReviewQueueItem {
  submission_id: string;
  subject_type: string;
  title: string;
  student: UserRef;
  submitted_at: string;
  attempt_no: number;
}

export interface MentorSubmissionDetail {
  submission: SubmissionOut;
  subject: { type: string; id: string; title: string; instructions: string; expected_deliverable: string };
  rubric: RubricCriterion[];
  history: SubmissionOut[];
  student: UserRef;
}

export interface ReviewIn {
  decision: ReviewDecision;
  scores: { criterion_id: string; points: number; comment?: string }[];
  feedback?: string;
  strengths?: string;
  improvements?: string;
}

export interface StaffStudent {
  student: UserRef;
  email: string;
  is_minor: boolean;
  guardian_consent_status: GuardianConsentStatus | string;
  /** Shape not detailed in contract r1 (`{...}`); rendered generically. */
  profile: Record<string, unknown>;
  enrolment: { status: string; applied_at: string | null; decided_at: string | null };
  mentor: UserRef | null;
  phases: PhaseProgress[];
}

export interface StaffStudentCareer {
  /** Shapes not detailed in contract r1 (`{...}`); rendered generically. */
  latest_run: Record<string, unknown> | null;
  selection: Record<string, unknown> | null;
}

export interface ReleasableTemplate {
  id: string;
  title: string;
  cadence: string;
  stage: string;
}

export interface StaffStudentTasks {
  items: TaskCard[];
  releasable_templates: ReleasableTemplate[];
}

// ---------- §5 Admin ----------
export interface AdminDashboard {
  students_total: number;
  pending_admissions: number;
  admitted: number;
  mentors: number;
}

export interface AdminStudentRow {
  id: string;
  full_name: string;
  email: string;
  is_minor: boolean;
  admission_status: AdmissionStatus;
  mentor: UserRef | null;
  current_phase: number | null;
}

export interface AdmissionRow {
  student: UserRef;
  email: string;
  is_minor: boolean;
  guardian_consent_status: GuardianConsentStatus | string;
  applied_at: string;
  qualification: string | null;
  specialization: string | null;
}

export interface MentorRow {
  id: string;
  full_name: string;
  email: string;
  assigned: number;
  max_students: number;
}

export interface RoleAdmin extends RoleDetail {
  status: "draft" | "published" | "archived";
  skills: { skill: SkillRef; importance: "core" | "secondary" | string; portfolio_target_count: number | null }[];
}

export interface RoleIn {
  title: string;
  sector: string;
  summary: string;
  description: string;
  eligibility_text: string;
  eligibility_criteria: { qualifications: string[]; specializations: string[] };
  industries: string[];
  growth_path?: string;
}

export interface RoleSkillIn {
  skill_id: string;
  importance: "core" | "secondary";
  portfolio_target_count?: number;
}

export interface SkillAdmin {
  id: string;
  name: string;
  kind: string;
  category: string | null;
}

export interface Organization {
  id: string;
  name: string;
  website: string | null;
}

export type VerificationStatus = "unverified" | "verified" | "rejected";

export interface ListingAdmin extends ListingPublic {
  description: string;
  verification_status: VerificationStatus;
  verified_by: UserRef | null;
  role_ids: string[];
}

export interface ListingIn {
  organization_id: string;
  title: string;
  description: string;
  source_url: string;
  retrieved_at: string;
  location?: string;
  role_ids: string[];
  skill_ids: string[];
}

export interface Analysis {
  id: string;
  version: number;
  status: "draft" | "published" | "superseded";
  listings_analyzed: number;
  organizations_covered: number;
  top_skills: unknown[];
  top_tools: unknown[];
  published_at: string | null;
}

export interface AuditLogRow {
  occurred_at: string;
  actor: UserRef | null;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string | null;
}
