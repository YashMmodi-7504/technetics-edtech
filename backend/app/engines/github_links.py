"""GitHub repository link validation for Phase 3 (doc phase-3-implementation-plan.md §6).

Pure functions, no I/O: the platform never fetches or visits the URL. Validation checks the
URL's format and structure only, not whether the repository exists, is public, or what it
contains. Only the canonical form `https://github.com/<owner>/<repo>` is ever stored.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlsplit

VALIDATOR_VERSION = "p3-gh-1.0"
RAW_URL_MAX = 500
TITLE_MIN, TITLE_MAX = 3, 150

_OWNER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$")
_REPO_RE = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
CANONICAL_RE = r"^https://github\.com/[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}$"

# Top-level GitHub paths that are not user or organisation accounts.
RESERVED_OWNERS = frozenset(
    {
        "about", "account", "apps", "blog", "codespaces", "collections", "contact",
        "customer-stories", "dashboard", "enterprise", "events", "explore", "features",
        "git-guides", "github", "issues", "join", "login", "logout", "marketplace", "new",
        "notifications", "orgs", "organizations", "pricing", "pulls", "readme", "search",
        "security", "sessions", "settings", "signup", "site", "sponsors", "stars", "team",
        "topics", "trending", "users",
    }
)  # fmt: skip
_HOSTS = {"github.com", "www.github.com"}


class LinkError(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True, slots=True)
class Repository:
    owner: str
    name: str

    @property
    def url(self) -> str:
        return f"https://github.com/{self.owner}/{self.name}"

    @property
    def key(self) -> str:
        """Case-insensitive identity used for duplicate detection (GitHub names are
        case-insensitive)."""
        return f"{self.owner.lower()}/{self.name.lower()}"


def parse_repository_url(raw: str) -> Repository:
    """Return the canonical repository for a pasted GitHub URL, or raise LinkError."""
    value = (raw or "").strip()
    if not value:
        raise LinkError("invalid_github_url", "Paste the GitHub repository link.")
    if len(value) > RAW_URL_MAX:
        raise LinkError(
            "invalid_github_url", "This link is too long to be a GitHub repository link."
        )
    if "://" not in value and value.lower().startswith(("github.com/", "www.github.com/")):
        value = "https://" + value
    try:
        parts = urlsplit(value)
    except ValueError as exc:
        raise LinkError("invalid_github_url", "This is not a valid link.") from exc
    if parts.scheme.lower() not in ("http", "https"):
        raise LinkError(
            "invalid_github_url", "Use a GitHub link that starts with https://github.com/."
        )
    host = (parts.hostname or "").lower()
    if parts.username or parts.password or parts.port or host not in _HOSTS:
        raise LinkError(
            "invalid_github_url",
            "Only GitHub repository links (https://github.com/<owner>/<repository>) are accepted.",
        )
    segments = [s for s in parts.path.split("/") if s]
    if not segments:
        raise LinkError("not_a_repository", "Paste the link to a repository, not to GitHub itself.")
    owner = segments[0]
    if owner.lower() in RESERVED_OWNERS:
        raise LinkError("not_a_repository", "This is a GitHub page, not a repository link.")
    if not _OWNER_RE.match(owner):
        raise LinkError("invalid_github_url", "The GitHub account name in this link is not valid.")
    if len(segments) == 1:
        raise LinkError("github_profile_link", "Paste the repository link, not your profile link.")
    name = segments[1]
    if name.lower().endswith(".git"):
        name = name[:-4]
    if name in (".", "..") or not _REPO_RE.match(name):
        raise LinkError("invalid_github_url", "The repository name in this link is not valid.")
    # Deeper paths (/tree/main, /blob/..., /issues) point inside the repository: keep its root.
    return Repository(owner=owner, name=name)


def clean_title(raw: str) -> str:
    title = " ".join((raw or "").split())
    if not TITLE_MIN <= len(title) <= TITLE_MAX:
        raise LinkError(
            "title_invalid",
            f"Enter a project title of {TITLE_MIN} to {TITLE_MAX} characters.",
        )
    return title


def is_canonical(url: str) -> bool:
    """True when `url` is exactly what parse_repository_url would store (re-validation)."""
    try:
        return parse_repository_url(url).url == url
    except LinkError:
        return False
