"""Phase 4 (Communication Skills) validation rules — pure functions, no I/O.

Used by the API on every save and again by the requirement evaluators at read and submit time,
so stored data is always re-validated with the same rules.

Storage rule: only plain structured text is accepted. Control characters, `data:` URIs and long
unbroken tokens (base64 or other encoded binary) are rejected.
"""

import re
import unicodedata

RULES_VERSION = "p4-1.0"
MAX_TOKEN = 120  # longest accepted run of non-space characters (except an https URL)
MAX_URL_TOKEN = 200

_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]|\N{LINE SEPARATOR}|\N{PARAGRAPH SEPARATOR}")
_BLANK_RUN = re.compile(r"\n{3,}")
_DATA_URI = re.compile(r"data:[a-z0-9.+-]+/[a-z0-9.+-]+", re.IGNORECASE)
_TOKEN = re.compile(r"\S+")


class TextError(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def clean_text(raw: str, *, max_chars: int, multiline: bool = True) -> str:
    """Normalise one student-written text and refuse anything that is not plain text.
    Returns "" for empty or whitespace-only input (callers decide whether that is allowed)."""
    text = unicodedata.normalize("NFC", raw).replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\t", " ")
    if _CONTROL.search(text):
        raise TextError("invalid_characters", "Remove special control characters from the text.")
    if not multiline:
        text = " ".join(text.split())
    text = "\n".join(line.rstrip() for line in text.split("\n"))
    text = _BLANK_RUN.sub("\n\n", text).strip()
    if _DATA_URI.search(text):
        raise TextError("embedded_data", "Embedded files or data are not accepted. Write text.")
    for token in _TOKEN.findall(text):
        limit = MAX_URL_TOKEN if token.lower().startswith("https://") else MAX_TOKEN
        if len(token) > limit:
            raise TextError(
                "unbroken_text",
                "The text contains a very long run of characters without spaces. "
                "Write in plain sentences.",
            )
    if len(text) > max_chars:
        raise TextError("too_long", f"Use at most {max_chars} characters.")
    return text


def word_count(text: str) -> int:
    """Whitespace-separated tokens containing at least one letter or digit (punctuation and
    emoji alone are not words). The frontend uses the same rule."""
    return sum(1 for t in _TOKEN.findall(text) if any(ch.isalnum() for ch in t))


def speaking_seconds(words: int, words_per_minute: int) -> int:
    return round(words * 60 / words_per_minute)


def check_words(text: str, min_words: int, max_words: int, label: str) -> TextError | None:
    n = word_count(text)
    if n == 0:
        return TextError("required", f"{label}: write your answer.")
    if n < min_words:
        return TextError("too_short", f"{label}: write at least {min_words} words (now {n}).")
    if n > max_words:
        return TextError("too_long", f"{label}: keep it to {max_words} words (now {n}).")
    return None


def overclaim_phrases(text: str, phrases: tuple[str, ...]) -> list[str]:
    """Phrases that may overstate ability or results. A hint only — never a validation error."""
    lowered = f" {text.lower()} "
    found: list[str] = []
    for phrase in phrases:
        if re.search(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", lowered):
            found.append(phrase)
    return found
