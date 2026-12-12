"""Phase 3 (Digital Footprint) instruction content: six steps with guidance, examples and
copyable templates (doc phase-3-implementation-plan.md §3). Wording to be reviewed by Technetics.

The student does everything on GitHub and LinkedIn themselves. The platform only shows these
instructions, records optional progress checkboxes and, in Part B, collects GitHub repository
links. Examples are labelled as examples; nothing here is required content.
"""

from dataclasses import dataclass, field


@dataclass(frozen=True, slots=True)
class Template:
    title: str
    text: str


@dataclass(frozen=True, slots=True)
class Step:
    number: int
    key: str
    title: str
    summary: str
    instructions: tuple[str, ...]
    examples: tuple[str, ...] = ()
    templates: tuple[Template, ...] = field(default=())


PROFILE_README = """# Hi, I'm <Your Name> 👋

**Aspiring <Target Role>** · SQL · Python · Power BI

I turn data into clear answers for business questions. I'm building a public portfolio of
practical projects while preparing for my first role as a <Target Role>.

## 🔧 Tools
SQL (<PostgreSQL / MySQL>) · Python (pandas, matplotlib) · Power BI · Excel

## 📂 Featured projects
- **<Project 1>** - <one line on the business question and the result> → <repository link>
- **<Project 2>** - <one line> → <repository link>
- **<Project 3>** - <one line> → <repository link>

## 📫 Contact
LinkedIn: <your LinkedIn profile link> · Email: <your professional email>
"""

PROJECT_README = """# <Project title>

**Tools:** <SQL / Python / Power BI> · **Dataset:** <name> ([source](<public dataset link>))

## Business question
<What problem does this project answer? Who would use the answer?>

## Data
<Where the data comes from, its size, and any cleaning you did. Public data only.>

## Approach
1. <Step 1, e.g. load the data and check quality>
2. <Step 2, e.g. write queries / analysis / build the model>
3. <Step 3, e.g. visualise and summarise>

## Key results
- <Finding 1 with a number>
- <Finding 2 with a number>

## How to run / view
<Commands, or which file to open. For Power BI: the .pbix file and the PDF export.>

## Repository structure
```
<folder layout, e.g. queries/, notebooks/, data/, images/>
```

## What I learned
<One or two honest sentences.>
"""

POWER_BI_README_EXTRA = """## Dashboard preview
![Overview page](images/overview.png)
![Detail page](images/detail.png)

## Files
- `<dashboard>.pbix` - the Power BI file (open in Power BI Desktop)
- `<dashboard>.pdf` - a PDF export for quick viewing
- `data/` - the (sample) data used, or a link to the public source

## KPIs and measures
| KPI | Definition (DAX) |
|---|---|
| <Total revenue> | `<SUM(Sales[Amount])>` |
"""

LINKEDIN_POST = """📊 New project: <Project title>

<One sentence on the business question.>

What I did:
🔹 <Step 1, e.g. cleaned 50,000 sales records with SQL>
🔹 <Step 2, e.g. analysed trends with Python>
🔹 <Step 3, e.g. built a Power BI dashboard>

Key result: <one finding with a number>.

🔗 GitHub repository: <GitHub repository link>

#<Tool> #<Tool> #DataAnalytics #Portfolio
"""

STEPS: tuple[Step, ...] = (
    Step(
        1,
        "footprint_why",
        "Why your digital footprint matters",
        "Recruiters look you up online. Your GitHub and LinkedIn are proof of what you can do.",
        (
            "Recruiters and hiring managers often check GitHub and LinkedIn before an interview. "
            "A CV says what you can do; public projects show it.",
            "GitHub holds your actual work: code, queries, notebooks, dashboards and clear "
            "README files. LinkedIn is where people discover that work.",
            "Keep your name, headline and target role consistent across your CV, GitHub and "
            "LinkedIn so recruiters recognise you.",
            "Protect privacy: never publish personal data, company-confidential data, "
            "passwords, API keys or .env files. Use public or self-generated datasets.",
            "Aim for quality and clarity: a small project with a clear README is worth more than "
            "a large project nobody can understand.",
        ),
        (
            "Example only: a recruiter spends about a minute on your GitHub. They should see your "
            "photo and headline, a short profile README, pinned projects for SQL, Python and "
            "Power BI, and README files that explain each project.",
        ),
    ),
    Step(
        2,
        "github_profile",
        "Create and complete your GitHub profile",
        "Set up a professional GitHub profile with a photo, bio, profile README and pinned work.",
        (
            "Sign up at github.com (or sign in) with a professional username, ideally close to "
            "your real name.",
            "Add a clear profile photo, your full name, a short bio with your target role, your "
            "location and a professional contact (for example your LinkedIn profile).",
            "Create a profile README: make a public repository with exactly your username as its "
            "name, then add a README.md. Its content appears at the top of your profile.",
            "Pin your best repositories (up to six): for example two SQL, two Python and two "
            "Power BI projects.",
            "Commit regularly and write meaningful commit messages; your activity graph shows "
            "consistency.",
        ),
        (
            'Example only - bio: "Aspiring Data Analyst | SQL · Python · Power BI | '
            'Turning data into business answers"',
        ),
        (Template("Profile README template", PROFILE_README),),
    ),
    Step(
        3,
        "sql_projects",
        "Publish 10 SQL projects on GitHub",
        "Ten repositories that each answer a business question with SQL.",
        (
            "A project is one business question (or a small set of related questions) answered "
            "with SQL on a real or realistic dataset.",
            "Use a clear structure, for example: README.md, schema.sql (tables), "
            "queries/ (one .sql file per question), data/ (small sample) or a link to the public "
            "source, and results/ (output tables or screenshots).",
            "In each README explain the business question, the data and its source, your "
            "approach, the key queries and the findings, with numbers.",
            "Comment your SQL so a reader can follow it. Use only public or self-generated data.",
            "Make each repository public, then copy its link for Part B (GitHub links).",
        ),
        (
            "Example only - project ideas: retail sales KPIs by region and month; customer "
            "retention cohorts; inventory reorder analysis; HR attrition by department; "
            "hospital appointment no-show analysis.",
        ),
        (Template("Project README template", PROJECT_README),),
    ),
    Step(
        4,
        "python_projects",
        "Publish 10 Python projects on GitHub",
        "Ten repositories with notebooks or scripts, outputs and a clear README.",
        (
            "Use Jupyter notebooks for analysis or .py scripts for tools; keep the code readable "
            "and the notebook outputs (charts, tables) visible.",
            "Add a requirements.txt listing the libraries (for example pandas, matplotlib) so "
            "others can run your work.",
            "Never commit secrets: no passwords, API keys or .env files. Add a .gitignore.",
            "Explain each project in its README with the same structure as your SQL projects: "
            "question, data, approach, results.",
            "Make each repository public, then copy its link for Part B.",
        ),
        (
            "Example only - project ideas: exploratory data analysis of sales data; data "
            "cleaning pipeline for a messy CSV; sales forecasting with a simple model; web data "
            "summary from a public API; automated Excel report generation.",
        ),
        (Template("Project README template", PROJECT_README),),
    ),
    Step(
        5,
        "power_bi_projects",
        "Publish 10 Power BI projects on GitHub",
        "Ten repositories, each with the .pbix file, a PDF export and screenshots in the repo.",
        (
            "For each dashboard, commit the .pbix file, a PDF export and screenshots of the main "
            "pages to the GitHub repository (on GitHub, not on this platform).",
            "Embed the screenshots in the README so the dashboard can be seen without "
            "Power BI Desktop.",
            "Mind GitHub's file size limit: files over 100 MB are rejected. Use a smaller sample "
            "of the data, or Git Large File Storage (LFS) for large files.",
            "Explain the KPIs and DAX measures, the data model and how to use the filters.",
            "Make each repository public, then copy its link for Part B.",
        ),
        (
            "Example only - dashboard ideas: sales performance overview; customer segmentation; "
            "HR headcount and attrition; finance budget vs actual; supply chain delivery times.",
        ),
        (
            Template("Project README template", PROJECT_README),
            Template("Power BI README additions", POWER_BI_README_EXTRA),
        ),
    ),
    Step(
        6,
        "linkedin_sharing",
        "Share your projects on LinkedIn",
        "Post about each project on LinkedIn and include its GitHub repository link.",
        (
            "Post about each project (or as a clear series) on your own LinkedIn profile.",
            "Tell a short story: the problem, what you did, the result, and what you learned.",
            "Include the GitHub repository link in every project post so people can see the work.",
            "Add one or two images (for example a chart or dashboard screenshot) and relevant "
            "hashtags for the tools.",
            "Keep your LinkedIn headline consistent with your GitHub bio and target role. This "
            "platform does not collect your LinkedIn links: posting is done by you on LinkedIn.",
        ),
        (
            'Example only - opening line: "Which regions really drive our margin? I analysed '
            '50,000 sales records with SQL to find out."',
        ),
        (Template("LinkedIn post template", LINKEDIN_POST),),
    ),
)
