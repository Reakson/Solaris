from unittest.mock import patch

from solaris.mail import send_invitation


def test_invitation_email_contains_recipient_organization_and_personal_link(monkeypatch):
    monkeypatch.setenv("PUBLIC_APP_URL", "https://vault.example.org")
    monkeypatch.setenv("SMTP_HOST", "smtp.example.org")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_SECURITY", "starttls")
    monkeypatch.setenv("SMTP_FROM", "invites@example.org")
    monkeypatch.delenv("SMTP_USERNAME", raising=False)

    with patch("solaris.mail.smtplib.SMTP", autospec=True) as transport:
        send_invitation("teammate@example.org", "Lotus Studio", "sample-invitation-token")

    smtp = transport.return_value.__enter__.return_value
    smtp.send_message.assert_called_once()
    message = smtp.send_message.call_args.args[0]
    assert message["To"] == "teammate@example.org"
    assert message["From"] == "invites@example.org"
    assert "Lotus Studio" in message.get_content()
    assert "https://vault.example.org/#invite=sample-invitation-token" in message.get_content()
