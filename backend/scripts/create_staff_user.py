"""Bootstrap a staff account (first super admin, or admins/mentors) from the command line.

Usage (from backend/):  uv run python -m scripts.create_staff_user --role super_admin \\
                            --email you@company.com --name "Full Name"
The password is prompted for (not echoed, not logged). The action is written to audit_logs.
"""

import argparse
import asyncio
import getpass
import sys
import uuid

from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import hash_password, password_policy_violations
from app.db.session import create_engine, create_sessionmaker
from app.models import MentorProfile, User
from app.models.enums import AccountOrigin, UserRole, UserStatus
from app.services import audit


async def create(role: UserRole, email: str, name: str, password: str) -> uuid.UUID:
    engine = create_engine(get_settings())
    try:
        async with create_sessionmaker(engine)() as session:
            if (await session.execute(select(User.id).where(User.email == email))).first():
                raise SystemExit("An account with this email already exists.")
            user = User(
                id=uuid.uuid4(), email=email, full_name=name, role=role,
                password_hash=hash_password(password), status=UserStatus.ACTIVE,
                created_via=AccountOrigin.ADMIN_CREATED,
            )  # fmt: skip
            session.add(user)
            await session.flush()
            if role is UserRole.MENTOR:
                session.add(MentorProfile(user_id=user.id))
            await audit.record(session, action="user.bootstrapped_cli", entity_type="user",
                               entity_id=user.id, after={"role": role.value})  # fmt: skip
            await session.commit()
            return user.id
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--role", choices=["super_admin", "admin", "mentor"], required=True)
    parser.add_argument("--email", required=True)
    parser.add_argument("--name", required=True)
    args = parser.parse_args()
    password = getpass.getpass("Password: ")
    if password != getpass.getpass("Repeat password: "):
        sys.exit("Passwords do not match.")
    problems = password_policy_violations(password, args.email)
    if problems:
        sys.exit(" ".join(problems))
    user_id = asyncio.run(
        create(UserRole(args.role), args.email.strip().lower(), args.name.strip(), password)
    )
    print(f"Created {args.role} account {user_id}")


if __name__ == "__main__":
    main()
