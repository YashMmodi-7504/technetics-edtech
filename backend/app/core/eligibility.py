"""Age eligibility for registration (decision 13 / 2026-11-21 decision 2).

- Ages are computed on the calendar date in India (Asia/Kolkata), the platform's legal context.
- A person born on 29 February is treated as having their birthday on 1 March in non-leap
  years. This is the conservative choice: it never makes someone an adult (or eligible) early.
- The age of majority (18) is a legal constant, not a setting. The minimum registration age is
  a protected, bounded setting (`registration.minimum_age`, initially 16).
"""

from datetime import date, datetime
from enum import StrEnum
from zoneinfo import ZoneInfo

INDIA_TZ = ZoneInfo("Asia/Kolkata")
AGE_OF_MAJORITY = 18
MINIMUM_AGE_FLOOR = 16  # lowering below this needs a code change and legal review
MINIMUM_AGE_CEILING = 21


class AgeCategory(StrEnum):
    INELIGIBLE = "ineligible"  # below the minimum registration age
    MINOR = "minor"  # eligible, but needs guardian consent
    ADULT = "adult"


def today_in_india(now: datetime | None = None) -> date:
    return (now or datetime.now(INDIA_TZ)).astimezone(INDIA_TZ).date()


def _birthday_in_year(dob: date, year: int) -> date:
    try:
        return dob.replace(year=year)
    except ValueError:  # 29 February in a non-leap year
        return date(year, 3, 1)


def age_on(dob: date, on: date) -> int:
    if dob > on:
        raise ValueError("date of birth is in the future")
    years = on.year - dob.year
    if on < _birthday_in_year(dob, on.year):
        years -= 1
    return years


def classify_age(dob: date, on: date, minimum_age: int) -> AgeCategory:
    if not MINIMUM_AGE_FLOOR <= minimum_age <= MINIMUM_AGE_CEILING:
        raise ValueError("minimum_age outside the permitted bounds")
    age = age_on(dob, on)
    if age < minimum_age:
        return AgeCategory.INELIGIBLE
    if age < AGE_OF_MAJORITY:
        return AgeCategory.MINOR
    return AgeCategory.ADULT


def majority_date(dob: date) -> date:
    """The date on which the person turns 18 (used to prompt for their own consent)."""
    return _birthday_in_year(dob, dob.year + AGE_OF_MAJORITY)
