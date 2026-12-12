"""Onboarding reference options (configuration, not user data).

Kept in code for the MVP; can move to admin-managed tables later without API changes.
"""

from typing import Any

QUALIFICATIONS: list[dict[str, Any]] = [
    {
        "code": "btech",
        "label": "B.Tech / B.E.",
        "specializations": [
            "Computer Science",
            "Information Technology",
            "Electronics & Communication",
            "Electrical",
            "Mechanical",
            "Civil",
            "Other",
        ],
    },
    {"code": "bca", "label": "BCA", "specializations": ["Computer Applications", "Other"]},
    {
        "code": "bsc",
        "label": "B.Sc",
        "specializations": ["Computer Science", "Mathematics", "Statistics", "Physics", "Other"],
    },
    {
        "code": "bcom",
        "label": "B.Com",
        "specializations": ["General", "Accounting & Finance", "Other"],
    },
    {"code": "mca", "label": "MCA", "specializations": ["Computer Applications", "Other"]},
    {
        "code": "mtech",
        "label": "M.Tech / M.E.",
        "specializations": ["Computer Science", "Data Science", "Artificial Intelligence", "Other"],
    },
    {
        "code": "msc",
        "label": "M.Sc",
        "specializations": [
            "Computer Science",
            "Data Science",
            "Statistics",
            "Mathematics",
            "Other",
        ],
    },
    {
        "code": "mba",
        "label": "MBA",
        "specializations": ["Business Analytics", "Finance", "Marketing", "Operations", "Other"],
    },
    {
        "code": "diploma",
        "label": "Diploma",
        "specializations": ["Computer Engineering", "Electronics", "Other"],
    },
]

CAREER_INTERESTS: list[dict[str, str]] = [
    {"code": "data_analytics", "label": "Data & analytics"},
    {"code": "software_development", "label": "Software development"},
    {"code": "ai_ml", "label": "Artificial intelligence & machine learning"},
    {"code": "cloud_devops", "label": "Cloud & DevOps"},
    {"code": "business_analysis", "label": "Business analysis"},
    {"code": "web_development", "label": "Web development"},
    {"code": "cybersecurity", "label": "Cybersecurity"},
    {"code": "government_jobs", "label": "Government sector roles"},
]

SECTORS: list[dict[str, str]] = [
    {"code": "private", "label": "Private sector"},
    {"code": "government", "label": "Government sector"},
    {"code": "both", "label": "Open to both"},
]

QUALIFICATION_LABELS = {q["code"]: q["label"] for q in QUALIFICATIONS}
INTEREST_CODES = {i["code"] for i in CAREER_INTERESTS}
