"""Phase 1 (Core Skills) step content: instructions and the two master prompts.

The master prompt wording is fixed by Technetics (2026-11-21). The platform only fills the
student's own profile details into prompt 1; the student runs the prompts themselves in an
external assistant (e.g. ChatGPT). Nothing here is generated or invented by the platform.
"""

from dataclasses import dataclass
from typing import Literal

MASTER_PROMPT_1 = (
    "My name is [Name]. I am a student of [Branch] pursuing my degree from [College Name]. "
    "My preferred career sector is [Private/Government]. Identify the top 20 job roles I am "
    "eligible to pursue after completing my degree. For each role, explain eligibility, "
    "responsibilities, required skills, and commonly used tools. Clearly distinguish roles I am "
    "directly eligible for from roles requiring additional qualifications or certifications."
)

MASTER_PROMPT_2 = (
    "Analyse the attached job research document line by line. Based only on the job "
    "descriptions and company information in this document, identify the top 5 skills and top "
    "5 tools required for this role. Explain why each is important, how frequently it appears, "
    "and which evidence from the document supports its importance. Do not invent requirements "
    "that are not supported by the document."
)

PLACEHOLDERS = ("[Name]", "[Branch]", "[College Name]", "[Private/Government]")

Completion = Literal["self", "auto"]


@dataclass(frozen=True, slots=True)
class Step:
    number: int
    key: str
    title: str
    completion: Completion
    instructions: tuple[str, ...]
    prompt: Literal[1, 2] | None = None


STEPS: tuple[Step, ...] = (
    Step(
        1,
        "academic_background",
        "Confirm your academic background",
        "self",
        (
            "Check your branch, college and preferred career sector below. They are taken from "
            "your profile and are used in Master Prompt 1.",
            "If anything is wrong or missing, update your profile first, then confirm.",
        ),
    ),
    Step(
        2,
        "roles_discovered",
        "Discover your 20 eligible job roles",
        "self",
        (
            "Copy Master Prompt 1 (your details are already filled in) and paste it into "
            "ChatGPT or a similar assistant.",
            "Read the answer carefully. Note which roles you are directly eligible for and which "
            "need additional qualifications or certifications.",
            "Keep your list of 20 roles. You will number them Role 1 to Role 20 in your research "
            "document; you do not need to type them here.",
        ),
        prompt=1,
    ),
    Step(
        3,
        "job_portal_profile",
        "Set up your job portal profile",
        "self",
        (
            "Create or update your profile on a job portal such as Naukri with your education, "
            "skills and contact details.",
            "You will use the portal yourself to search for real job listings. The platform "
            "does not search or copy listings for you.",
        ),
    ),
    Step(
        4,
        "research_started",
        "Start role-wise research",
        "self",
        (
            "Take your roles one at a time. Search the job portal using the role title as "
            "the keyword.",
            "Open real listings from different companies that match the role.",
        ),
    ),
    Step(
        5,
        "listings_collected",
        "Collect company and job details",
        "self",
        (
            "For every listing you use, write down four things: Company Name, Job Title, Job "
            "Description and Key Skills.",
            "Copy the details exactly as the listing shows them. Do not make up companies or "
            "requirements.",
        ),
    ),
    Step(
        6,
        "documents_prepared",
        "Prepare a Word document for each role",
        "self",
        (
            "Start each role's section with a numbered heading: Role 1: <role title>, Role 2: "
            '<role title>, and so on up to Role 20. The word "Role" and the number are needed.',
            "Under the heading, add a table with the columns Company Name | Job Title | Job "
            "Description | Key Skills, with one row per listing. Alternatively, write each "
            "listing as labelled lines (Company Name: …, Job Title: …, Job Description: …, Key "
            "Skills: …).",
        ),
    ),
    Step(
        7,
        "all_roles_researched",
        "Repeat for all 20 roles",
        "self",
        (
            "Repeat steps 4 to 6 for every role until all 20 roles have their company listings "
            "in your document.",
        ),
    ),
    Step(
        8,
        "roles_analysed",
        "Analyse each role with Master Prompt 2",
        "self",
        (
            "For each role, attach that role's research document to ChatGPT (or a similar "
            "assistant) and paste Master Prompt 2.",
            "Check that every skill and tool in the answer is supported by your document.",
            'At the end of that role\'s section, add a "Top 5 Skills" heading followed by the '
            'five skills numbered 1 to 5, and a "Top 5 Tools" heading followed by the five '
            "tools numbered 1 to 5. You can keep the explanations from the answer under each item.",
        ),
        prompt=2,
    ),
    Step(
        9,
        "findings",
        "Record skills, tools and preferred role",
        "self",
        (
            "Master Prompt 2 gives you, for each role, the top 5 skills and top 5 tools that real "
            "job listings ask for. Make sure all 20 role sections in your document include them "
            "(see step 8): they are read from your PDF, so you do not type them here.",
            "After your PDF is validated, choose your preferred role: the one you will build "
            "towards in the next phases. Compare the roles' skills and tools and pick the one "
            "that fits your strengths and interests. The platform never chooses for you.",
            "Then select your core skills from your preferred role's top skills: the skills you "
            "will focus on developing.",
        ),
    ),
    Step(
        10,
        "pdf_upload",
        "Upload one consolidated PDF",
        "auto",
        (
            "Combine all 20 role documents into one Word file and save it as a PDF (File > "
            "Save As > PDF). Do not scan or photograph pages: the PDF must contain readable text.",
            "The PDF must contain all 20 role headings (Role 1 to Role 20). Under each: its "
            "company listings, each with Company Name, Job Title, Job Description and Key "
            "Skills, then its Top 5 Skills and Top 5 Tools.",
            "The PDF is checked automatically. If something is missing or duplicated, you will "
            "see exactly what to fix and can upload a corrected file. Nothing is saved until "
            "the whole PDF passes.",
            "When it passes, your roles, listings, skills and tools are saved to your account "
            "automatically. Then choose your preferred role and core skills to finish Phase 1.",
        ),
    ),
)

SELF_STEP_KEYS = frozenset(s.key for s in STEPS if s.completion == "self")


def fill_prompt_1(
    name: str | None, branch: str | None, college: str | None, sector: str | None
) -> tuple[str, list[str]]:
    """Fill the student's own details into Master Prompt 1. Missing values keep their
    placeholder and are reported so the student can complete their profile."""
    sector_text = {
        "private": "Private",
        "government": "Government",
        "both": "Private and Government",
    }.get(sector or "")
    values = {
        "[Name]": (name or "").strip() or None,
        "[Branch]": (branch or "").strip() or None,
        "[College Name]": (college or "").strip() or None,
        "[Private/Government]": sector_text,
    }
    text = MASTER_PROMPT_1
    missing: list[str] = []
    for placeholder, value in values.items():
        if value:
            text = text.replace(placeholder, value)
        else:
            missing.append(placeholder.strip("[]"))
    return text, missing
