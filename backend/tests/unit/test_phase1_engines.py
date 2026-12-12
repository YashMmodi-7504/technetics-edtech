"""Phase 1 pure engines: market aggregation, rule-based recommendations and roadmap."""

import uuid

from app.engines import market, recommendation_rules, roadmap_rules

SQL, PY, PBI, EXCEL = (uuid.uuid4() for _ in range(4))


def _listing(org: uuid.UUID, *skills: tuple[uuid.UUID, str, str]) -> market.ListingFacts:
    return market.ListingFacts(uuid.uuid4(), org, tuple(skills))


def test_aggregation_counts_distinct_organisations_not_listings() -> None:
    org_a, org_b, org_c = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    s_sql, s_py, t_pbi = (SQL, "SQL", "skill"), (PY, "Python", "skill"), (PBI, "Power BI", "tool")
    result = market.aggregate(
        [
            _listing(org_a, s_sql, s_py),
            _listing(org_a, s_sql),  # same org twice
            _listing(org_b, s_sql, t_pbi),
            _listing(org_c, s_py, t_pbi),
        ]
    )
    assert result["listings_analyzed"] == 4 and result["organizations_covered"] == 3
    top = {s["name"]: s for s in result["top_skills"]}
    assert top["SQL"]["org_count"] == 2 and top["SQL"]["listing_count"] == 3
    assert top["SQL"]["pct"] == 66.7
    assert [t["name"] for t in result["top_tools"]] == ["Power BI"]


def test_aggregation_of_nothing_is_empty_not_invented() -> None:
    result = market.aggregate([])
    assert result["top_skills"] == [] and result["organizations_covered"] == 0


STUDENT = recommendation_rules.StudentFacts(
    "btech", "Computer Science", "private", frozenset({"data_analytics"})
)


def _role(
    title: str, sector: str = "private", **criteria: list[str]
) -> recommendation_rules.RoleFacts:
    return recommendation_rules.RoleFacts(str(uuid.uuid4()), title, sector, criteria, ("SQL",))


def test_eligibility_filter_excludes_mismatched_roles() -> None:
    ok = _role(
        "Data Analyst", qualifications=["btech", "bsc"], related_interests=["data_analytics"]
    )
    wrong_qual = _role("Chartered Role", qualifications=["bcom"])
    gov_only = _role("Govt Analyst", sector="government")
    eligible, matches = recommendation_rules.recommend(STUDENT, [ok, wrong_qual, gov_only])
    assert [r.title for r in eligible] == ["Data Analyst"]
    assert matches[0].fit_score > 50 and "rule-based" in matches[0].rationale.lower()


def test_recommendations_never_padded_and_capped_at_20() -> None:
    roles = [_role(f"Role {i}") for i in range(25)]
    eligible, matches = recommendation_rules.recommend(STUDENT, roles)
    assert len(eligible) == 25 and len(matches) == 20
    few = [_role("Only one")]
    assert len(recommendation_rules.recommend(STUDENT, few)[1]) == 1


def test_interest_overlap_ranks_higher() -> None:
    match = _role("Analyst", related_interests=["data_analytics"])
    other = _role("Developer", related_interests=["web_development"])
    _, matches = recommendation_rules.recommend(STUDENT, [other, match])
    assert matches[0].role_id == match.role_id


def test_roadmap_is_grounded_in_evidence_and_ordered_by_demand() -> None:
    top_skills = [
        {"skill_id": str(SQL), "name": "SQL", "pct": 80.0},
        {"skill_id": str(PY), "name": "Python", "pct": 60.0},
    ]
    top_tools = [{"skill_id": str(PBI), "name": "Power BI", "pct": 70.0}]
    core = [{"skill_id": str(EXCEL), "name": "Excel", "kind": "tool"}]
    _summary, items = roadmap_rules.build("Data Analyst", top_skills, top_tools, core)
    titles = [i.title for i in items]
    assert titles[:4] == ["Learn SQL", "Learn Power BI", "Learn Python", "Learn Excel"]
    assert "80.0% of employers" in items[0].description
    assert any(i.item_type == "project" and i.phase_number == 3 for i in items)
    assert items[-1].phase_number == 4
    assert [i.sequence for i in items] == list(range(1, len(items) + 1))
