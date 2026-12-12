"""All ORM models. Importing this package registers every table on `Base.metadata`.

Milestone 1: 20 tables (checklist doc 14 §2). 48-hour slice Phase 1: +16 approved tables
(doc 15 §3). Phase 1 Core Skills (2026-11-21): +4 tables
(documentation/phase-1-implementation-plan.md).
Adding any other table requires approval.
"""

from app.models.career import (
    AIGeneration,
    CareerRecommendation,
    CareerSelection,
    RecommendationRun,
    Roadmap,
    RoadmapItem,
)
from app.models.catalog import CareerRole, CareerRoleSkill, Skill
from app.models.identity import AuthSession, AuthToken, Consent, User
from app.models.people import (
    Cohort,
    Enrolment,
    GuardianConsent,
    Institution,
    MentorAssignment,
    MentorProfile,
    StudentProfile,
)
from app.models.phase1_core import (
    Phase1PdfSubmission,
    Phase1RoleFinding,
    Phase1RoleListing,
    Phase1StepProgress,
    Phase1StudentRole,
)
from app.models.phase2 import (
    Phase2Evidence,
    Phase2Milestone,
    Phase2Project,
    Phase2Task,
    Phase2TaskCompletion,
    Phase2TaskWindow,
)
from app.models.phase3 import Phase3Repository, Phase3StepProgress
from app.models.phase4 import (
    Phase4Check,
    Phase4PracticeSession,
    Phase4ProjectStory,
    Phase4Response,
    Phase4SelfAssessment,
)
from app.models.phases import PhaseRequirement, PhaseReview, PhaseSetting, StudentPhaseProgress
from app.models.research import (
    AnalysisListing,
    JobListing,
    JobListingRole,
    JobListingSkill,
    Organization,
    ResearchSource,
    RoleMarketAnalysis,
)
from app.models.system import AuditLog, BackgroundJob, EmailDelivery, Notification, SystemSetting

__all__ = [
    "AIGeneration",
    "AnalysisListing",
    "AuditLog",
    "AuthSession",
    "AuthToken",
    "BackgroundJob",
    "CareerRecommendation",
    "CareerRole",
    "CareerRoleSkill",
    "CareerSelection",
    "Cohort",
    "Consent",
    "EmailDelivery",
    "Enrolment",
    "GuardianConsent",
    "Institution",
    "JobListing",
    "JobListingRole",
    "JobListingSkill",
    "MentorAssignment",
    "MentorProfile",
    "Notification",
    "Organization",
    "Phase1PdfSubmission",
    "Phase1RoleFinding",
    "Phase1RoleListing",
    "Phase1StepProgress",
    "Phase1StudentRole",
    "Phase2Evidence",
    "Phase2Milestone",
    "Phase2Project",
    "Phase2Task",
    "Phase2TaskCompletion",
    "Phase2TaskWindow",
    "Phase3Repository",
    "Phase3StepProgress",
    "Phase4Check",
    "Phase4PracticeSession",
    "Phase4ProjectStory",
    "Phase4Response",
    "Phase4SelfAssessment",
    "PhaseRequirement",
    "PhaseReview",
    "PhaseSetting",
    "RecommendationRun",
    "ResearchSource",
    "Roadmap",
    "RoadmapItem",
    "RoleMarketAnalysis",
    "Skill",
    "StudentPhaseProgress",
    "StudentProfile",
    "SystemSetting",
    "User",
]
