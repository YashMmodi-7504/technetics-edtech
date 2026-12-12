"""Transactional email adapters (decision 9: configurable provider).

- SmtpEmailSender: any SMTP relay (local: Mailpit on 127.0.0.1:1025).
- MemoryEmailSender: keeps messages in-process (tests only).
"""

import asyncio
import smtplib
import ssl
import uuid
from dataclasses import dataclass, field
from email.message import EmailMessage
from typing import Protocol

from app.core.config import Settings


@dataclass(frozen=True, slots=True)
class OutgoingEmail:
    to: str
    subject: str
    body: str


class EmailSender(Protocol):
    provider_name: str

    async def send(self, message: OutgoingEmail) -> str:
        """Send and return a provider message id."""
        ...


class SmtpEmailSender:
    provider_name = "smtp"

    def __init__(self, settings: Settings) -> None:
        self._s = settings

    def _send_sync(self, message: OutgoingEmail) -> str:
        msg = EmailMessage()
        message_id = f"<{uuid.uuid4().hex}@technetics.invalid>"
        msg["From"] = self._s.email_from
        msg["To"] = message.to
        msg["Subject"] = message.subject
        msg["Message-ID"] = message_id
        msg.set_content(message.body)
        with smtplib.SMTP(self._s.smtp_host, self._s.smtp_port, timeout=15) as smtp:
            if self._s.smtp_use_tls:
                smtp.starttls(context=ssl.create_default_context())
            if self._s.smtp_username and self._s.smtp_password:
                smtp.login(self._s.smtp_username, self._s.smtp_password.get_secret_value())
            smtp.send_message(msg)
        return message_id

    async def send(self, message: OutgoingEmail) -> str:
        return await asyncio.to_thread(self._send_sync, message)


@dataclass
class MemoryEmailSender:
    provider_name: str = "memory"
    outbox: list[OutgoingEmail] = field(default_factory=list)

    async def send(self, message: OutgoingEmail) -> str:
        self.outbox.append(message)
        return f"memory-{len(self.outbox)}"


def build_email_sender(settings: Settings) -> EmailSender:
    if settings.email_provider == "memory":
        return MemoryEmailSender()
    return SmtpEmailSender(settings)
