import os
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import urlsplit

from fastapi import HTTPException


def send_invitation(email: str, organization: str, token: str):
    origin = os.getenv("PUBLIC_APP_URL", "http://localhost:8080").rstrip("/")
    address = urlsplit(origin)
    if address.scheme != "https" and not (address.scheme == "http" and address.hostname in {"localhost", "127.0.0.1"}):
        raise HTTPException(503, "Configure a secure public application URL before sending invitations.")
    mail = EmailMessage()
    mail["Subject"] = "Your Solaris workspace invitation"
    mail["From"] = os.getenv("SMTP_FROM", "solaris@localhost")
    mail["To"] = email
    mail.set_content(f"You have been invited to join {organization} on Solaris.\n\n"
                     f"Open your personal link to request access:\n{origin}/#invite={token}\n\n"
                     "An administrator will review your request. Reopen the same link to check your "
                     "status and enroll after approval. This link expires in 24 hours; do not forward it.")
    mode = os.getenv("SMTP_SECURITY", "starttls")
    host = os.getenv("SMTP_HOST", "")
    if not host or mode not in {"starttls", "tls", "none"}:
        raise HTTPException(503, "Invitation email is not configured.")
    port = int(os.getenv("SMTP_PORT", "465" if mode == "tls" else "587"))
    user = os.getenv("SMTP_USERNAME")
    if user and mode == "none":
        raise HTTPException(503, "SMTP credentials require TLS.")
    try:
        context = ssl.create_default_context()
        with (smtplib.SMTP_SSL(host, port, timeout=10, context=context) if mode == "tls"
              else smtplib.SMTP(host, port, timeout=10)) as smtp:
            if mode == "starttls":
                smtp.starttls(context=context)
            if user:
                smtp.login(user, os.environ.get("SMTP_PASSWORD", ""))
            smtp.send_message(mail)
    except (OSError, smtplib.SMTPException) as error:
        raise HTTPException(503, "Email delivery failed. Check the mail service and retry.") from error
