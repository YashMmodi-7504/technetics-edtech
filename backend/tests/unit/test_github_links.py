"""Phase 3 GitHub repository link validation (app/engines/github_links.py). No network."""

import pytest

from app.engines.github_links import (
    LinkError,
    Repository,
    clean_title,
    is_canonical,
    parse_repository_url,
)


@pytest.mark.parametrize(
    "raw",
    [
        "https://github.com/Example-Student-Dev/retail-sql-kpis",
        "http://github.com/Example-Student-Dev/retail-sql-kpis",
        "https://www.github.com/Example-Student-Dev/retail-sql-kpis",
        "github.com/Example-Student-Dev/retail-sql-kpis",
        "  https://github.com/Example-Student-Dev/retail-sql-kpis/  ",
        "https://github.com/Example-Student-Dev/retail-sql-kpis.git",
        "https://github.com/Example-Student-Dev/retail-sql-kpis/tree/main/queries",
        "https://github.com/Example-Student-Dev/retail-sql-kpis/blob/main/README.md",
        "https://github.com/Example-Student-Dev/retail-sql-kpis?tab=readme-ov-file#results",
        "HTTPS://GITHUB.COM/Example-Student-Dev/retail-sql-kpis",
    ],
)
def test_accepted_forms_are_canonicalised(raw: str) -> None:
    repo = parse_repository_url(raw)
    assert repo == Repository("Example-Student-Dev", "retail-sql-kpis")
    assert repo.url == "https://github.com/Example-Student-Dev/retail-sql-kpis"
    assert repo.key == "example-student-dev/retail-sql-kpis"


def test_organisation_and_unusual_valid_names() -> None:
    assert parse_repository_url("https://github.com/technetics-org/Power.BI_sales-2026").url == (
        "https://github.com/technetics-org/Power.BI_sales-2026"
    )
    assert parse_repository_url("https://github.com/a/b").url == "https://github.com/a/b"


@pytest.mark.parametrize(
    ("raw", "code"),
    [
        ("", "invalid_github_url"),
        ("   ", "invalid_github_url"),
        ("not a link", "invalid_github_url"),
        ("https://gitlab.com/example-student/repo", "invalid_github_url"),
        ("https://gist.github.com/example-student/123abc", "invalid_github_url"),
        ("https://example-student.github.io/portfolio", "invalid_github_url"),
        ("https://raw.githubusercontent.com/example-student/repo/main/x.sql", "invalid_github_url"),
        ("https://github.com.evil.example/example-student/repo", "invalid_github_url"),
        ("https://user:pass@github.com/example-student/repo", "invalid_github_url"),
        ("https://github.com:8443/example-student/repo", "invalid_github_url"),
        ("ftp://github.com/example-student/repo", "invalid_github_url"),
        ("javascript:alert(1)", "invalid_github_url"),
        ("data:text/html,<script>x</script>", "invalid_github_url"),
        ("https://bit.ly/abc123", "invalid_github_url"),
        ("https://github.com", "not_a_repository"),
        ("https://github.com/", "not_a_repository"),
        ("https://github.com/example-student", "github_profile_link"),
        ("https://github.com/example-student/", "github_profile_link"),
        ("https://github.com/orgs/technetics/repositories", "not_a_repository"),
        ("https://github.com/settings/profile", "not_a_repository"),
        ("https://github.com/topics/sql", "not_a_repository"),
        ("https://github.com/marketplace/actions", "not_a_repository"),
        ("https://github.com/-example-student/repo", "invalid_github_url"),
        ("https://github.com/example-student-/repo", "invalid_github_url"),
        ("https://github.com/as--ha/repo", "invalid_github_url"),
        ("https://github.com/" + "a" * 40 + "/repo", "invalid_github_url"),
        ("https://github.com/example-student/" + "r" * 101, "invalid_github_url"),
        ("https://github.com/example-student/re po", "invalid_github_url"),
        ("https://github.com/example-student/..", "invalid_github_url"),
        ("https://github.com/" + "x" * 600, "invalid_github_url"),
    ],
)
def test_refused_links(raw: str, code: str) -> None:
    with pytest.raises(LinkError) as exc:
        parse_repository_url(raw)
    assert exc.value.code == code


def test_profile_link_message_is_helpful() -> None:
    with pytest.raises(LinkError) as exc:
        parse_repository_url("https://github.com/example-student")
    assert exc.value.message == "Paste the repository link, not your profile link."


def test_duplicate_key_is_case_insensitive() -> None:
    a = parse_repository_url("https://github.com/Example-Student/Sales-SQL")
    b = parse_repository_url("github.com/example-student/sales-sql.git")
    assert a.key == b.key and a.url != b.url


def test_titles() -> None:
    assert clean_title("  Retail   sales KPIs ") == "Retail sales KPIs"
    for bad in ("", "ab", "x" * 151):
        with pytest.raises(LinkError) as exc:
            clean_title(bad)
        assert exc.value.code == "title_invalid"
    assert clean_title("x" * 150) == "x" * 150


def test_is_canonical_for_revalidation() -> None:
    assert is_canonical("https://github.com/example-student/sales-sql")
    assert not is_canonical("https://github.com/example-student/sales-sql/")
    assert not is_canonical("http://github.com/example-student/sales-sql")
    assert not is_canonical("https://github.com/example-student")
