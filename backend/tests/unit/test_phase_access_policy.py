"""PHASE_ACCESS_POLICY fail-safe rules (no database needed).

The temporary all-phase access mode ("open", alias "all_open") must never be switched on by
accident: a missing or unrecognised value, or an ENVIRONMENT that is not set explicitly, keeps
sequential access, and production refuses to start with "open" unless
PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION=true acknowledges it explicitly.
"""

from typing import Any

import pytest

from app.core.config import Environment, Settings

KEYS: dict[str, Any] = {"jwt_signing_keys": {"k1": "x" * 64}, "jwt_active_kid": "k1"}


@pytest.fixture(autouse=True)
def _no_inherited_switches(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("ENVIRONMENT", "PHASE_ACCESS_POLICY", "PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION"):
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
    with pytest.raises(ValueError, match="PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION=true"):
        make(environment=Environment.PRODUCTION, phase_access_policy=value)


@pytest.mark.parametrize("ack", [False, "false", "0", "no", "off"])
def test_production_refuses_open_without_a_true_acknowledgement(ack: object) -> None:
    with pytest.raises(ValueError, match="PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION=true"):
        make(
            environment=Environment.PRODUCTION,
            phase_access_policy="open",
            phase_access_allow_open_in_production=ack,
        )


@pytest.mark.parametrize("value", ["open", "all_open"])
def test_production_allows_open_with_explicit_acknowledgement(value: str) -> None:
    s = make(
        environment=Environment.PRODUCTION,
        phase_access_policy=value,
        phase_access_allow_open_in_production=True,
    )
    assert s.phase_access_policy == "open"


def test_production_acknowledgement_from_environment_variables(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("PHASE_ACCESS_POLICY", "open")
    monkeypatch.setenv("PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION", "true")
    assert make().phase_access_policy == "open"
    # Restoring sequential access needs only the policy value: the acknowledgement alone
    # opens nothing.
    monkeypatch.setenv("PHASE_ACCESS_POLICY", "sequential")
    assert make().phase_access_policy == "sequential"
    monkeypatch.delenv("PHASE_ACCESS_POLICY")
    assert make().phase_access_policy == "sequential"


def test_acknowledgement_alone_does_not_open_phases() -> None:
    for env in (Environment.STAGING, Environment.PRODUCTION):
        s = make(environment=env, phase_access_allow_open_in_production=True)
        assert s.phase_access_policy == "sequential"


def test_invalid_policy_in_production_falls_back_to_sequential() -> None:
    s = make(
        environment=Environment.PRODUCTION,
        phase_access_policy="all-open",
        phase_access_allow_open_in_production=True,
    )
    assert s.phase_access_policy == "sequential"


def test_production_starts_with_sequential_access() -> None:
    s = make(environment=Environment.PRODUCTION, phase_access_policy="sequential")
    assert s.phase_access_policy == "sequential"


def test_policy_in_effect_is_logged_at_start_up(capsys: pytest.CaptureFixture[str]) -> None:
    import json

    from app.main import create_app

    settings = make(
        environment=Environment.PRODUCTION,
        phase_access_policy="open",
        phase_access_allow_open_in_production=True,
        log_json=True,
    )
    create_app(settings)
    events = [
        json.loads(line) for line in capsys.readouterr().out.splitlines() if line.startswith("{")
    ]
    assert any(
        e.get("event") == "phase_access_policy"
        and e.get("policy") == "open"
        and e.get("environment") == "production"
        for e in events
    ), events


def test_start_up_errors_do_not_echo_settings_values() -> None:
    secret = "do-not-log-" + "y" * 40
    with pytest.raises(ValueError) as excinfo:
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            environment=Environment.PRODUCTION,
            phase_access_policy="open",
            db_app_password=secret,
            **KEYS,
        )
    assert secret[:12] not in str(excinfo.value)
    assert "x" * 20 not in str(excinfo.value)  # the JWT key
