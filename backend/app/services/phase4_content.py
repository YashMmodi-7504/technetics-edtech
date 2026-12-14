"""Phase 4 (Communication Skills) content: modules, lessons, examples, prompts, interview
questions and checklists (doc phase-4-implementation-plan.md). Wording to be reviewed by Technetics.

Everything a student writes is about their own, real work. Examples are labelled "Example only"
and are hypothetical; nothing here asks a student to invent experience, results or impact.

The catalogue also defines every item key the API accepts and its word limits, so content can be
changed here without a migration (the database only checks the key format and length limits).
"""

from dataclasses import dataclass, field

WORDS_PER_MINUTE = 130  # assumed calm speaking rate, used for estimated speaking time


@dataclass(frozen=True, slots=True)
class Lesson:
    key: str
    title: str
    points: tuple[str, ...]
    appropriate: tuple[str, ...] = ()
    inappropriate: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Item:
    """One free-text answer the student writes (stored in phase4_responses)."""

    key: str
    module: str
    group: str
    title: str
    prompt: str
    min_words: int
    max_words: int
    hint: str = ""
    example: str = ""
    original: str = ""  # rewrite scenarios: the message to improve
    has_question: bool = False  # Q&A preparation: the student writes the question too
    allows_reflection: bool = False
    target_seconds: int | None = None


@dataclass(frozen=True, slots=True)
class Check:
    key: str
    module: str
    label: str


@dataclass(frozen=True, slots=True)
class Module:
    number: int
    key: str
    title: str
    summary: str
    intro: tuple[str, ...]
    lessons: tuple[Lesson, ...] = field(default=())


# --- modules ------------------------------------------------------------------------------------

MODULES: tuple[Module, ...] = (
    Module(
        1,
        "introduction",
        "My Introduction",
        "Introduce yourself clearly in 30 seconds, 60 seconds and 2 minutes.",
        (
            "Write three versions of your introduction. Each one is a complete answer to "
            '"Tell me about yourself", at a different length.',
            "Use a simple shape: who you are, what you have learned, what you have built (your "
            "real projects), and what role you are preparing for.",
            "Say only what is true. A clear, honest introduction is more convincing than a "
            "list of big words.",
            "Read each version aloud with the timer. The estimated time assumes a calm pace of "
            f"about {WORDS_PER_MINUTE} words per minute.",
        ),
    ),
    Module(
        2,
        "project_stories",
        "My Project Stories",
        "Explain one SQL, one Python and one Power BI project with 5W1H.",
        (
            "Choose three of the projects you published in Phase 3: one SQL, one Python and one "
            "Power BI.",
            "Answer What, Why, Who, When, Where and How, then describe the problem, data, tools, "
            "method, challenges, solutions, actual results, limitations and future improvements.",
            "Describe what you actually did and what the data actually showed. If the project "
            "used sample or public data, say so. If you are not sure of a number, do not "
            "guess it.",
            "Limitations are not weaknesses: explaining them shows you understand your work.",
        ),
    ),
    Module(
        3,
        "speaking",
        "Speaking Practice",
        "Practise pace, tone, clarity, pauses, confidence and body language with a timer.",
        (
            "Pick something you wrote (an introduction or a project story), start the timer and "
            "say it aloud. You can also record yourself and play it back: recordings stay in your "
            "browser and are never uploaded.",
            "After each practice, rate yourself honestly on the six areas and write a short "
            "reflection: what went well and one thing to improve next time.",
            "Practise in front of a mirror or a friend if you can. Log at least three sessions.",
        ),
        (
            Lesson(
                "pace",
                "Pace",
                (
                    "Aim for a calm pace of about 120 to 140 words per minute.",
                    "Nervousness makes most people speed up; slow down on purpose at the start.",
                ),
            ),
            Lesson(
                "tone",
                "Tone",
                (
                    "Sound interested and friendly, not flat or overexcited.",
                    "Let your voice go down at the end of a statement so it sounds settled.",
                ),
            ),
            Lesson(
                "clarity",
                "Clarity",
                (
                    "Use short sentences and plain words. Explain a technical term the first "
                    "time you use it.",
                    "Start with the answer, then give the detail.",
                ),
            ),
            Lesson(
                "pauses",
                "Pauses",
                (
                    "A short pause before an important point helps the listener follow you.",
                    'Replace "umm" and "like" with a silent pause; silence sounds calm.',
                ),
            ),
            Lesson(
                "confidence",
                "Confidence",
                (
                    "Confidence comes from knowing your own work, not from big claims.",
                    "Make eye contact (or look at the camera), sit or stand upright, and "
                    "breathe slowly before you begin.",
                ),
            ),
            Lesson(
                "body_language",
                "Body language",
                (
                    "Keep an open posture, relaxed shoulders and natural hand movement.",
                    "Nod while listening and smile when greeting; avoid crossed arms or "
                    "looking at your phone.",
                ),
            ),
        ),
    ),
    Module(
        4,
        "professional",
        "Professional Communication",
        "Humility, professional language, respect, listening and workplace etiquette.",
        (
            "Read the five short lessons. Each shows appropriate and inappropriate responses "
            "(all examples are hypothetical).",
            "Then rewrite four messages so they are professional, honest and respectful.",
        ),
        (
            Lesson(
                "humility",
                "Humility without undermining yourself",
                (
                    "Humility means being accurate about what you know, not hiding it. State "
                    "what you did with quiet confidence.",
                    "Give credit to others and to the resources you used.",
                    "Do not exaggerate skills, experience, results or business impact. "
                    "Interviewers usually ask follow-up questions, and accuracy builds trust.",
                    "When you do not know something, say so and explain how you would find out.",
                ),
                (
                    'Example only: "I built this dashboard on a public sales dataset. I am '
                    "comfortable with basic DAX measures and I am still learning time "
                    'intelligence functions."',
                    'Example only: "I have not used that tool yet. I have used a similar one, '
                    "and I would start with the official documentation and a small test "
                    'project."',
                ),
                (
                    'Example only: "I am an expert in Power BI and my dashboard increased '
                    'sales by 40%." (a claim that cannot be supported by a practice project)',
                    'Example only: "I am just a fresher, I don\'t really know anything." '
                    "(undermines real work you have done)",
                ),
            ),
            Lesson(
                "professional_language",
                "Professional language",
                (
                    "Write in full sentences with a greeting, a clear purpose and a polite close.",
                    "Avoid slang, text abbreviations, all capitals and too many exclamation marks.",
                    "Be specific: say what you need, by when, and why.",
                ),
                (
                    'Example only: "Hello Priya, could you share the updated sales file by '
                    'Thursday? I need it to finish the monthly report. Thank you."',
                ),
                ('Example only: "hey send the file asap!!!"',),
            ),
            Lesson(
                "respectful_communication",
                "Respectful communication and disagreement",
                (
                    "Disagree with ideas, never with people. Acknowledge the other view first.",
                    "Support your view with data or reasons, and stay open to being wrong.",
                    "Raise concerns privately and calmly; never blame in public.",
                ),
                (
                    'Example only: "I see why a bar chart is simpler. I suggested a line chart '
                    "because we are showing a trend over twelve months. Could we try both and "
                    'compare?"',
                ),
                ('Example only: "That is wrong. My way is obviously better."',),
            ),
            Lesson(
                "listening",
                "Listening",
                (
                    "Let people finish. Do not plan your reply while they are still talking.",
                    "Repeat the key point back to check your understanding.",
                    "Ask a clarifying question before you answer if the question is unclear.",
                ),
                (
                    'Example only: "Just to check I understood: you want the report by region, '
                    'not by product. Is that right?"',
                ),
                ("Example only: interrupting to answer before the question is finished.",),
            ),
            Lesson(
                "workplace_etiquette",
                "Workplace etiquette",
                (
                    "Be on time, reply within a reasonable time, and tell people early if a "
                    "deadline is at risk.",
                    "Own your mistakes: say what happened, what you have done to fix it, and "
                    "how you will prevent it.",
                    "Respect confidentiality: never share company data, passwords or private "
                    "conversations.",
                ),
                (
                    "Example only: \"I found an error in yesterday's report: one filter was "
                    "missing. I have corrected it and added a check so it does not happen "
                    'again."',
                ),
                ('Example only: "The numbers were wrong because the data was bad, not me."',),
            ),
        ),
    ),
    Module(
        5,
        "interview",
        "Interview Preparation",
        "Add your target job, then prepare for interviews in five simple steps.",
        (
            "Step 1: save the job role you are preparing for. Company, job description and "
            "other details are optional.",
            "Steps 2 and 3: open an AI tool of your choice in a new tab and paste the master "
            "prompt to get 100 interview questions. The platform never receives them.",
            "Step 4: prepare your own answers outside the platform. Understand, do not memorise.",
            "Step 5: explore the companies from your Phase 1 research and apply.",
        ),
    ),
    Module(
        6,
        "showcase",
        "Final Showcase",
        "Prepare a 5 to 7 minute presentation of your work and the questions you may be asked.",
        (
            "Write short speaker notes for each part of the outline. The suggested timings add "
            "up to about six and a half minutes.",
            "Prepare three questions you expect, with honest answers.",
            "Use the checklist to review your explanation, rehearse with the 7-minute timer, "
            "then complete your final self-assessment and compare it with your starting point.",
            "Nothing is uploaded: present live from your own GitHub projects when asked.",
        ),
    ),
)
MODULE_KEYS = tuple(m.key for m in MODULES)


# --- free-text items ----------------------------------------------------------------------------

INTRODUCTIONS: tuple[Item, ...] = (
    Item(
        "intro.30s", "introduction", "introductions", "30-second introduction",
        "Who you are, your main skills and the role you are preparing for.",
        45, 90, target_seconds=30,
        example="Example only: \"Hello, I'm Asha. I recently completed a B.Tech in Computer "
        "Science and I'm preparing for a data analyst role. I work with SQL, Python and Power BI, "
        "and I have published practice projects on GitHub, such as a retail sales analysis using "
        "a public dataset. I enjoy turning data into clear answers, and I'm looking for a role "
        "where I can keep learning from an experienced team.\"",
    ),
    Item(
        "intro.60s", "introduction", "introductions", "60-second introduction",
        "Add your education, one or two projects you built and what you learned from them.",
        100, 170, target_seconds=60,
    ),
    Item(
        "intro.2min", "introduction", "introductions", "2-minute introduction",
        "A fuller story: your background, how you learned your skills, your best projects with "
        "honest results, what you are still learning, and why this role interests you.",
        200, 340, target_seconds=120,
    ),
)  # fmt: skip

REWRITES: tuple[Item, ...] = (
    Item(
        "pc.rewrite.1", "professional", "rewrites", "Asking for help",
        "Rewrite this message to a senior colleague so it is polite, specific and professional.",
        25, 250,
        original="hey i'm stuck on the sql thing u gave me. pls fix it fast",
    ),
    Item(
        "pc.rewrite.2", "professional", "rewrites", "Overclaiming in an interview",
        "Rewrite this answer so it is honest about a practice project, while still showing what "
        "you did well.",
        25, 250,
        original="I am an expert in Python and my analysis saved the company lakhs of rupees.",
    ),
    Item(
        "pc.rewrite.3", "professional", "rewrites", "Disagreeing with a teammate",
        "Rewrite this reply so it disagrees respectfully and gives a reason.",
        25, 250,
        original="No, your chart is wrong. Do it my way.",
    ),
    Item(
        "pc.rewrite.4", "professional", "rewrites", "Admitting a mistake and a knowledge gap",
        "Rewrite this message so it owns the mistake, explains the fix, and admits honestly "
        "what you still need to learn.",
        25, 250,
        original="The report numbers were wrong but it's not my fault, the data was bad. Also I "
        "never learned that formula anyway.",
    ),
)  # fmt: skip

_INTERVIEW: dict[str, tuple[tuple[str, str], ...]] = {
    "technical": (
        ("What is the difference between WHERE and HAVING in SQL?",
         "Explain in plain words, then give a small example from your own work."),
        ("Explain an INNER JOIN and a LEFT JOIN to someone who does not know SQL.",
         "Use a simple everyday comparison, then the technical detail."),
        ("How do you handle missing or incorrect values in a dataset with Python?",
         "Describe the checks you make and why you choose one approach over another."),
        ("What is a measure in Power BI, and how is it different from a calculated column?",
         "Say when you would use each. If you are unsure, say what you know and how you would "
         "check."),
        ("How would you explain a chart you built to a manager with no technical background?",
         "Focus on the question the chart answers and the one finding that matters."),
        ("How do you check that your analysis results are correct?",
         "Mention concrete checks: totals, row counts, sample rows, comparing with the source."),
    ),
    "project": (
        ("Walk me through one of your projects from start to finish.",
         "Use your project story: the question, the data, what you did and what you found."),
        ("Why did you choose this dataset, and what are its limitations?",
         "Be honest about sample, public or self-generated data."),
        ("What was the hardest problem in this project, and how did you solve it?",
         "Describe your actual steps, including what did not work at first."),
        ("If you did this project again, what would you do differently?",
         "Show what you learned; this is a strength, not a weakness."),
        ("How did you decide which tools and methods to use?",
         "Explain the trade-off you considered."),
        ("What result are you most proud of, and how do you know it is accurate?",
         "Quote only results you can explain and support."),
    ),
    "behavioural": (
        ("Tell me about yourself.",
         "You can build on your 60-second introduction."),
        ("Tell me about a time you made a mistake. What did you do?",
         "Own it, explain the fix and what you changed afterwards."),
        ("Describe a time you disagreed with someone. How did you handle it?",
         "Show respect for the other person and how you reached a decision."),
        ("Tell me about a time you had to learn something new quickly.",
         "Describe how you learned, not only that you did."),
        ("How do you respond when you receive critical feedback?",
         "Give a real example and what you changed because of it."),
        ("What would you do if you were asked a question you could not answer?",
         "Explain how you would admit it professionally and follow up."),
    ),
}  # fmt: skip
INTERVIEW_GROUPS = tuple(_INTERVIEW)
INTERVIEW_GROUP_LABEL = {
    "technical": "Technical",
    "project": "Project",
    "behavioural": "Behavioural",
}
INTERVIEW: tuple[Item, ...] = tuple(
    Item(
        f"iq.{group}.{n}", "interview", group, f"{INTERVIEW_GROUP_LABEL[group]} question {n}",
        question, 40, 400, hint=hint, allows_reflection=True,
    )
    for group, questions in _INTERVIEW.items()
    for n, (question, hint) in enumerate(questions, start=1)
)  # fmt: skip
QUESTIONS_PER_GROUP = 6

OUTLINE: tuple[Item, ...] = (
    Item("sc.outline.opening", "showcase", "outline", "Opening and introduction (0:45)",
         "Greet, introduce yourself briefly and say what you will show.", 15, 250,
         target_seconds=45),
    Item("sc.outline.sql", "showcase", "outline", "SQL project (1:30)",
         "The question, the data, your approach and the actual result.", 15, 250,
         target_seconds=90),
    Item("sc.outline.python", "showcase", "outline", "Python project (1:30)",
         "The question, the data, your approach and the actual result.", 15, 250,
         target_seconds=90),
    Item("sc.outline.power_bi", "showcase", "outline", "Power BI project (1:30)",
         "The dashboard's purpose, the key KPIs and one insight.", 15, 250,
         target_seconds=90),
    Item("sc.outline.learning", "showcase", "outline", "Limitations and what I learned (0:45)",
         "Honest limitations of your work and what you would improve.", 15, 250,
         target_seconds=45),
    Item("sc.outline.close", "showcase", "outline", "Close (0:30)",
         "Summarise, thank the audience and invite questions.", 15, 250,
         target_seconds=30),
)  # fmt: skip
QA_PREP: tuple[Item, ...] = tuple(
    Item(
        f"sc.qa.{n}",
        "showcase",
        "qa",
        f"Likely question {n}",
        "Write a question you expect about your projects, and your honest answer.",
        25,
        250,
        has_question=True,
    )
    for n in (1, 2, 3)
)
QUESTION_MIN_WORDS, QUESTION_MAX_WORDS = 5, 40

ITEMS: tuple[Item, ...] = INTRODUCTIONS + REWRITES + INTERVIEW + OUTLINE + QA_PREP
ITEMS_BY_KEY: dict[str, Item] = {i.key: i for i in ITEMS}
REFLECTION_MAX_WORDS = 150


# --- optional checklists ------------------------------------------------------------------------

CHECKS: tuple[Check, ...] = (
    *(Check(f"pc.lesson.{lesson.key}", "professional", f"I have read: {lesson.title}")
      for lesson in MODULES[3].lessons),
    Check("sc.check.question", "showcase", "I state the business question before the details."),
    Check("sc.check.data", "showcase", "I say where the data came from and whether it is public "
          "or sample data."),
    Check("sc.check.own_work", "showcase", "I describe only work I actually did."),
    Check("sc.check.results", "showcase", "Every number I quote is a real result I can explain."),
    Check("sc.check.limitations", "showcase", "I explain at least one limitation honestly."),
    Check("sc.check.plain_language", "showcase", "I explain technical terms in plain language."),
    Check("sc.check.timing", "showcase", "My rehearsal fits in 5 to 7 minutes."),
)  # fmt: skip
CHECK_KEYS = frozenset(c.key for c in CHECKS)


# --- project story fields -----------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class StoryField:
    key: str
    label: str
    prompt: str
    min_words: int
    max_chars: int


_W5H1 = 1500
_DETAIL = 2000
STORY_FIELDS: tuple[StoryField, ...] = (
    StoryField("what", "What", "What is the project? What does it do or answer?", 15, _W5H1),
    StoryField("why", "Why", "Why did you build it? What question or problem motivated it?",
               15, _W5H1),
    StoryField("who", "Who", "Who would use the result, and who worked on it (you alone or a "
               "team)?", 15, _W5H1),
    StoryField("when_text", "When", "When did you build it, and how long did it take?", 3, _W5H1),
    StoryField("where_text", "Where", "Where was it done (self-study, course, internship) and "
               "where can it be seen (the GitHub repository)?", 3, _W5H1),
    StoryField("how", "How", "How did you build it, step by step?", 15, _W5H1),
    StoryField("problem", "Problem", "The business problem in one or two sentences.", 15,
               _DETAIL),
    StoryField("dataset_source", "Dataset and source", "Which data, where it came from, its size "
               "and whether it is public, sample or self-generated.", 15, _DETAIL),
    StoryField("tools", "Tools", "Tools, languages and libraries you used.", 3, _DETAIL),
    StoryField("methodology", "Methodology", "Your approach: cleaning, analysis, modelling, "
               "visualisation.", 15, _DETAIL),
    StoryField("challenges", "Challenges", "What was difficult?", 15, _DETAIL),
    StoryField("solutions", "Solutions", "How you solved those challenges.", 15, _DETAIL),
    StoryField("results", "Actual results", "What you actually found or built. Quote only "
               "numbers you can explain; do not claim business impact you did not measure.",
               15, _DETAIL),
    StoryField("limitations", "Limitations", "What your project cannot show, and why.", 15,
               _DETAIL),
    StoryField("improvements", "Future improvements", "What you would do next.", 15, _DETAIL),
)  # fmt: skip
STORY_FIELD_KEYS = tuple(f.key for f in STORY_FIELDS)
STORY_EXAMPLE = (
    'Example only (What): "An analysis of two years of a public retail sales dataset to find '
    'which regions and product categories drive profit margin." (Results): "Two of five regions '
    "produced most of the profit in this dataset; discounts above 20% were linked to negative "
    'margins. This is a practice dataset, so the findings are not about a real company."'
)


# --- speaking practice and self-assessment ------------------------------------------------------

EXERCISES: dict[str, str] = {
    "intro_30": "30-second introduction",
    "intro_60": "60-second introduction",
    "intro_120": "2-minute introduction",
    "project_story": "A project story",
    "interview_answer": "An interview answer",
    "showcase": "Final showcase rehearsal",
    "free": "Free topic",
}
SPEAKING_DIMENSIONS: dict[str, str] = {
    "pace": "Pace",
    "tone": "Tone",
    "clarity": "Clarity",
    "pauses": "Pauses",
    "confidence": "Confidence",
    "body_language": "Body language",
}
SESSION_DURATION_MIN, SESSION_DURATION_MAX = 10, 900
SESSION_REFLECTION_MIN_WORDS, SESSION_REFLECTION_MAX_WORDS = 5, 120

ASSESSMENT_DIMENSIONS: dict[str, str] = {
    "introduce_self": "I can introduce myself clearly.",
    "explain_projects": "I can explain my projects using What, Why, Who, When, Where and How.",
    "speak_confidently": "I can speak calmly, confidently and humbly.",
    "explain_simply": "I can explain technical ideas in plain language.",
    "answer_questions": "I can answer project and interview questions.",
    "present_honestly": "I can present and justify my work without exaggerating.",
}
ASSESSMENT_NOTE_MAX = 1000
BASELINE_EXPLANATION = (
    "This first self-assessment records your starting point before Phase 4. It is saved once and "
    "cannot be changed afterwards, so that at the end you can compare it honestly with your "
    "final self-assessment. There are no right or wrong ratings; nobody grades them."
)

OVERCLAIM_PHRASES: tuple[str, ...] = (
    "expert", "mastered", "master of", "best in", "the best", "perfect", "perfectly",
    "100% accurate", "100 percent accurate", "flawless", "revolutionary", "world-class",
    "guaranteed", "never make mistakes", "know everything", "ninja", "guru",
)  # fmt: skip
HUMILITY_HINT = (
    "Consider measured language: describe what you actually did and what the data showed. "
    "Confident and accurate is stronger than a big claim."
)
JOB_READY_NOTE = (
    "Job Ready means you have completed all four Technetics phases. It recognises your "
    "preparation; it is not a guarantee of employment."
)


# --- Interview Preparation, Step 1 (target job) -------------------------------------------------
# Stored as plain-text phase4_responses rows under these keys. They are deliberately not in
# ITEMS_BY_KEY, so they never appear as written answers. Questions and answers are never stored.

JOB_PREFIX = "iq.job."
JOB_ROLE_MIN = 2
JOB_FIELDS: tuple[tuple[str, int, bool], ...] = (
    # (field, max characters, multiline)
    ("role", 150, False),
    ("company", 150, False),
    ("description", 4000, True),
    ("details", 1500, True),
    ("link", 500, False),
)
JOB_KEYS = {name: f"{JOB_PREFIX}{name}" for name, _max, _ml in JOB_FIELDS}
JOB_MAX = {name: max_chars for name, max_chars, _ml in JOB_FIELDS}
