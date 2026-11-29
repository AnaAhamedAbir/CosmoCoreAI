import logging
from typing import Optional
from fastapi_mail import FastMail, MessageSchema, ConnectionConfig, MessageType
from pydantic import EmailStr
from app.core.config import settings

logger = logging.getLogger(__name__)


def _get_mail_config() -> Optional[ConnectionConfig]:
    """Build SMTP ConnectionConfig strictly from environment settings (no hardcoded credentials)."""
    if not (settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD):
        return None

    return ConnectionConfig(
        MAIL_USERNAME=settings.SMTP_USER,
        MAIL_PASSWORD=settings.SMTP_PASSWORD,
        MAIL_FROM=settings.SMTP_FROM or settings.SMTP_USER,
        MAIL_PORT=settings.SMTP_PORT,
        MAIL_SERVER=settings.SMTP_HOST,
        MAIL_STARTTLS=settings.SMTP_STARTTLS,
        MAIL_SSL_TLS=settings.SMTP_SSL_TLS,
        USE_CREDENTIALS=True,
        VALIDATE_CERTS=True,
    )


async def send_reset_email(email: EmailStr, token: str) -> bool:
    """Send a password reset email using configured SMTP settings."""
    conf = _get_mail_config()
    if conf is None:
        logger.warning(
            "[EmailUtils] SMTP credentials are not configured (SMTP_HOST/SMTP_USER/SMTP_PASSWORD). "
            "Skipping password reset email dispatch."
        )
        return False

    base_url = (settings.FRONTEND_URL or "http://localhost:2026").rstrip("/")
    reset_link = f"{base_url}/reset-password?token={token}"

    html = f"""
    <h3>Password Reset Request</h3>
    <p>Hello,</p>
    <p>We received a request to reset your password for {settings.PROJECT_NAME}.</p>
    <p>Click the link below to reset it (valid for 15 minutes):</p>
    <br>
    <a href="{reset_link}" style="padding: 10px 20px; background-color: #6366F1; color: white; text-decoration: none; border-radius: 5px;">Reset Password</a>
    <br><br>
    <p>If you did not request this, please ignore this email.</p>
    """

    message = MessageSchema(
        subject=f"Reset Your {settings.PROJECT_NAME} Password",
        recipients=[email],
        body=html,
        subtype=MessageType.html,
    )

    fm = FastMail(conf)
    await fm.send_message(message)
    return True


async def send_verification_email(email: EmailStr, otp_code: str) -> bool:
    """Send a 6-digit email verification code using configured SMTP settings."""
    conf = _get_mail_config()
    if conf is None:
        logger.info(
            f"[EmailUtils] SMTP not configured. Dev verification OTP for {email}: {otp_code}"
        )
        return False

    html = f"""
    <h3>Verify Your {settings.PROJECT_NAME} Email</h3>
    <p>Hello,</p>
    <p>Use the verification code below to activate your account (valid for 15 minutes):</p>
    <div style="font-size: 24px; font-weight: bold; letter-spacing: 6px; padding: 12px 18px; background: #111827; color: #22d3ee; display: inline-block; border-radius: 8px;">
        {otp_code}
    </div>
    <br><br>
    <p>If you did not create this account, please ignore this email.</p>
    """

    message = MessageSchema(
        subject=f"{settings.PROJECT_NAME} Verification Code: {otp_code}",
        recipients=[email],
        body=html,
        subtype=MessageType.html,
    )

    fm = FastMail(conf)
    await fm.send_message(message)
    return True


def is_smtp_configured() -> bool:
    """Return True if SMTP credentials are configured in environment settings."""
    return _get_mail_config() is not None


async def send_sentinel_alert_email(
    email: EmailStr,
    title: str,
    symbol: str,
    market: str,
    condition_label: str,
    details: str,
    price: Optional[float] = None,
) -> bool:
    """Send a triggered Sentinel market alert email if SMTP is configured."""
    conf = _get_mail_config()
    if conf is None:
        return False

    price_row = (
        f"<p style='margin:6px 0'><strong>Live Price:</strong> ${price:,.6g}</p>"
        if price is not None
        else ""
    )
    html = f"""
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="margin: 0 0 12px 0; color: #0f172a;">{title}</h2>
        <p style="margin: 6px 0;"><strong>Asset:</strong> {symbol} ({market.upper()})</p>
        <p style="margin: 6px 0;"><strong>Rule:</strong> {condition_label}</p>
        {price_row}
        <p style="margin: 12px 0; color: #334155;">{details}</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
        <p style="font-size: 12px; color: #64748b;">Sent by {settings.PROJECT_NAME} 24/7 Sentinel Engine</p>
    </div>
    """
    message = MessageSchema(
        subject=f"[{settings.PROJECT_NAME} Sentinel] {title}",
        recipients=[email],
        body=html,
        subtype=MessageType.html,
    )
    fm = FastMail(conf)
    await fm.send_message(message)
    return True
