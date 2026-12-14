"""Phase 4 rules (pure functions) and the content catalogue's internal consistency."""

import re

import pytest

from app.engines.phase4_rules import (
    MAX_TOKEN,
    TextError,
    check_words,
    clean_text,
    overclaim_phrases,
    speaking_seconds,
    word_count,
)
from app.models.phase4 import CHECK_KEY_RE, EXERCISE_KEYS, ITEM_KEY_RE, SPEAKING_COLUMNS
from app.services import phase4_content as content


def words(n: int) -> str:
    return " ".join(f"word{i}" for i in range(n))


# --- text hygiene -------------------------------------------------------------------------------


def test_clean_text_normalises_whitespace_and_line_endings() -> None:
    raw = "  Hello\r\nworld\t here  \r\n\r\n\r\n\r\nNext   \n"
    assert clean_text(raw, max_chars=100) == "Hello\nworld  here\n\nNext"
    assert clean_text("  a \n b  ", max_chars=10, multiline=False) == "a b"
    assert clean_text("   \n\t  ", max_chars=10) == ""


def test_clean_text_applies_unicode_nfc() -> None:
    decomposed = "Cafe\N{COMBINING ACUTE ACCENT}"  # "e" + combining acute accent
    assert clean_text(decomposed, max_chars=10) == "Caf\N{LATIN SMALL LETTER E WITH ACUTE}"


@pytest.mark.parametrize(
    "bad", ["abc\x00def", "bell\x07", "line\N{LINE SEPARATOR}sep", "esc\x1b[31m"]
)
def test_clean_text_rejects_control_characters(bad: str) -> None:
    with pytest.raises(TextError) as exc:
        clean_text(bad, max_chars=100)
    assert exc.value.code == "invalid_characters"


def test_clean_text_rejects_embedded_data_and_base64_runs() -> None:
    with pytest.raises(TextError) as exc:
        clean_text("see data:image/png;base64,iVBORw0KGgo=", max_chars=500)
    assert exc.value.code == "embedded_data"
    blob = "QUJD" * 40  # 160 characters without a space, like base64 content
    with pytest.raises(TextError) as exc:
        clean_text(f"My answer {blob}", max_chars=500)
    assert exc.value.code == "unbroken_text"
    # At the limit is fine; an https URL may be longer than an ordinary token.
    assert clean_text("x" * MAX_TOKEN, max_chars=500) == "x" * MAX_TOKEN
    url = "https://github.com/example-student-dev/" + "r" * 150
    assert clean_text(f"Repository: {url}", max_chars=500).endswith(url)
    with pytest.raises(TextError):
        clean_text("https://github.com/" + "r" * 200, max_chars=500)


def test_clean_text_enforces_max_chars_after_cleaning() -> None:
    assert clean_text("  " + "a " * 5 + "  ", max_chars=9) == "a a a a a"
    with pytest.raises(TextError) as exc:
        clean_text("a" * 11, max_chars=10)
    assert exc.value.code == "too_long"


# --- word counts and speaking time ------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "n"),
    [
        ("", 0),
        ("   ", 0),
        ("Hello world", 2),
        ("Hello,   world!  ", 2),
        ("well-known data-driven results", 3),
        ("I'm a B.Tech graduate", 4),
        ("Sales grew 12% in Q3 — see below", 7),
        ("line one\nline two\n\nline three", 6),
        ("🙂 👍 — …", 0),  # emoji and punctuation alone are not words
        ("SQL, Python & Power BI", 4),
    ],
)
def test_word_count(text: str, n: int) -> None:
    assert word_count(text) == n


def test_speaking_seconds() -> None:
    assert speaking_seconds(65, 130) == 30
    assert speaking_seconds(130, 130) == 60
    assert speaking_seconds(0, 130) == 0


def test_check_words_boundaries() -> None:
    assert check_words(words(45), 45, 90, "Intro") is None
    assert check_words(words(90), 45, 90, "Intro") is None
    short = check_words(words(44), 45, 90, "Intro")
    long = check_words(words(91), 45, 90, "Intro")
    empty = check_words("   ", 45, 90, "Intro")
    assert short is not None and short.code == "too_short" and "now 44" in short.message
    assert long is not None and long.code == "too_long" and "now 91" in long.message
    assert empty is not None and empty.code == "required"


# --- humility hints ---------------------------------------------------------------------------


def test_overclaim_phrases_are_hints_matched_on_word_boundaries() -> None:
    phrases = content.OVERCLAIM_PHRASES
    assert overclaim_phrases("I am an Expert in SQL and it is 100% accurate.", phrases) == [
        "expert",
        "100% accurate",
    ]
    assert overclaim_phrases("I asked an experienced analyst for feedback.", phrases) == []
    assert overclaim_phrases("I used a perfectly ordinary dataset.", phrases) == ["perfectly"]
    assert overclaim_phrases("", phrases) == []


# --- content catalogue ------------------------------------------------------------------------


def test_modules_and_item_catalogue_are_consistent() -> None:
    assert [m.key for m in content.MODULES] == [
        "introduction",
        "project_stories",
        "speaking",
        "professional",
        "interview",
        "showcase",
    ]
    keys = [i.key for i in content.ITEMS]
    assert len(keys) == len(set(keys))
    assert all(re.match(ITEM_KEY_RE, k) for k in keys)
    assert all(re.match(CHECK_KEY_RE, c.key) for c in content.CHECKS)
    assert all(i.module in content.MODULE_KEYS for i in content.ITEMS)
    assert all(0 < i.min_words < i.max_words for i in content.ITEMS)


def test_approved_introduction_ranges() -> None:
    ranges = {i.key: (i.min_words, i.max_words, i.target_seconds) for i in content.INTRODUCTIONS}
    assert ranges == {
        "intro.30s": (45, 90, 30),
        "intro.60s": (100, 170, 60),
        "intro.2min": (200, 340, 120),
    }


def test_six_questions_in_each_interview_group() -> None:
    assert content.INTERVIEW_GROUPS == ("technical", "project", "behavioural")
    for group in content.INTERVIEW_GROUPS:
        items = [i for i in content.INTERVIEW if i.group == group]
        assert len(items) == content.QUESTIONS_PER_GROUP == 6
        assert all(i.allows_reflection for i in items)
    assert len({i.prompt for i in content.INTERVIEW}) == 18


def test_examples_are_labelled_and_content_never_asks_for_media() -> None:
    examples = [i.example for i in content.ITEMS if i.example] + [content.STORY_EXAMPLE]
    for m in content.MODULES:
        for lesson in m.lessons:
            examples += list(lesson.appropriate) + list(lesson.inappropriate)
    assert examples and all(e.startswith("Example only") for e in examples)
    text = " ".join(
        [*(line for m in content.MODULES for line in m.intro), *(i.prompt for i in content.ITEMS)]
    ).lower()
    for request in ("upload your", "upload a", "submit a video", "attach"):
        assert request not in text
    # Voice practice may be recorded, but only in the student's browser: content must say so.
    assert "nothing is uploaded" in text and "never uploaded" in text


def test_professional_lessons_cover_the_required_topics() -> None:
    lessons = {lesson.key for lesson in content.MODULES[3].lessons}
    assert lessons == {
        "humility",
        "professional_language",
        "respectful_communication",
        "listening",
        "workplace_etiquette",
    }
    humility = content.MODULES[3].lessons[0]
    joined = " ".join(humility.points).lower()
    assert "do not exaggerate" in joined and "do not know" in joined


def test_speaking_and_assessment_dimensions_match_the_database() -> None:
    assert tuple(content.SPEAKING_DIMENSIONS) == SPEAKING_COLUMNS
    assert tuple(content.EXERCISES) == EXERCISE_KEYS
    assert len(content.ASSESSMENT_DIMENSIONS) == 6
    assert "not a guarantee of employment" in content.JOB_READY_NOTE
