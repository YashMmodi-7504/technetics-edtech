"""PHASE_ACCESS_POLICY fail-safe rules (no database needed).

The temporary all-phase access mode ("open", alias "all_open") must never be switched on by
accident: a missing or unrecognised value, or an ENVIRONMENT that is not set explicitly, keeps
sequential access, and production refuses to start with "open".
"""

from typing import Any

import pytest

from app.core.config import Environment, Settings

KEYS: dict[str, Any] = {"jwt_signing_keys": {"k1": "x" * 64}, "jwt_active_kid": "k1"}


@pytest.fixture(autouse=True)
def _no_inherited_switches(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("ENVIRONMENT", "PHASE_ACCESS_POLICY"):
        monkeypatch.delenv(name, raising=False)


def make(**kwargs: Any) -> Settings:
    return Settings(_env_file=None, **KEYS, **kwargs)  # type: ignore[call-arg]


def test_missing_setting_means_sequential() -> None:
    assert make(environment=Environment.STAGING).phase_access_policy == "sequential"


@pytest.mark.parametrize("value", ["open", "all_open", "ALL_OPEN", " Open "])
def test_open_and_all_open_enable_all_phase_access(value: str) -> None:
    assert (
        make(environment=Environment.STAGING, phase_access_policy=value).phase_access_policy
        == "open"
    )


@pytest.mark.parametrize(
    "value", ["", "unlocked", "true", "1", "opened", "all-open", None, 1, True]
)
def test_unrecognised_values_fall_back_to_sequential(value: object) -> None:
    s = make(environment=Environment.STAGING, phase_access_policy=value)
    assert s.phase_access_policy == "sequential"


def test_open_is_ignored_when_environment_is_not_set() -> None:
    # ENVIRONMENT defaults to local, which cannot tell staging from production: stay sequential.
    assert make(phase_access_policy="open").phase_access_policy == "sequential"


def test_environment_variables_are_honoured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "staging")
    monkeypatch.setenv("PHASE_ACCESS_POLICY", "all_open")
    assert make().phase_access_policy == "open"
    monkeypatch.delenv("ENVIRONMENT")
    assert make().phase_access_policy == "sequential"


@pytest.mark.parametrize("value", ["open", "all_open"])
def test_production_cannot_start_with_all_phase_access(value: str) -> None:
    with pytest.raises(ValueError, match="PHASE_ACCESS_POLICY=open is not allowed in production"):
        make(environment=Environment.PRODUCTION, phase_access_policy=value)


def test_production_starts_with_sequential_access() -> None:
    s = make(environment=Environment.PRODUCTION, phase_access_policy="sequential")
    assert s.phase_access_policy == "sequential"
