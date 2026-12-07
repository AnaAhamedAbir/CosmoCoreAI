import asyncio
from datetime import timedelta
from typing import Any, Optional
import logging
import uuid
import httpx
from fastapi import APIRouter, Body, Depends, HTTPException, Header, Form, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from sqlalchemy.orm import Session

from app import crud, models, schemas
from app.api import deps
from app.core import security
from app.core.config import settings
from app.core.presence import (
    ONLINE_TTL_SECONDS,
    mark_user_offline_sync,
    touch_user_presence_sync,
)
from app.core.user_logs import emit_user_log_sync
from app.core.rate_limiter import enforce_rate_limit, rate_limit_by_ip
from app.core.totp import (
    build_otpauth_uri,
    generate_numeric_otp,
    generate_totp_secret,
    verify_totp_code,
)
from app import utils, email_utils

router = APIRouter()
logger = logging.getLogger(__name__)


def _store_email_otp(email: str, otp_code: str, ttl_seconds: int = 900) -> None:
    try:
        r = utils.get_redis_client()
        r.set(f"email_otp:{email.strip().lower()}", otp_code, ex=ttl_seconds)
    except Exception as e:
        logger.debug(f"[Auth] Failed to store email OTP in Redis: {e}")


def _verify_and_consume_email_otp(email: str, otp_code: str) -> bool:
    try:
        r = utils.get_redis_client()
        key = f"email_otp:{email.strip().lower()}"
        stored = r.get(key)
        if stored is None:
            return False
        if isinstance(stored, bytes):
            stored = stored.decode("utf-8")
        if str(stored).strip() == str(otp_code).strip():
            r.delete(key)
            return True
        return False
    except Exception as e:
        logger.debug(f"[Auth] Failed to verify email OTP from Redis: {e}")
        return False


@router.post(
    "/register",
    response_model=schemas.UserResponse,
    dependencies=[Depends(rate_limit_by_ip("auth_register", max_requests=10, window_seconds=300))],
)
async def register_user(user: schemas.UserCreate, db: Session = Depends(deps.get_db)):
    normalized_email = user.email.strip().lower()
    db_user = crud.get_user_by_email(db, email=normalized_email)
    if db_user:
        raise HTTPException(
            status_code=400,
            detail="Email already registered",
        )
    user_payload = schemas.UserCreate(
        email=normalized_email,
        password=user.password,
        full_name=user.full_name,
    )
    created = crud.create_user(db=db, user=user_payload)

    otp_code = generate_numeric_otp(6)
    _store_email_otp(normalized_email, otp_code)
    try:
        await email_utils.send_verification_email(normalized_email, otp_code)
    except Exception as e:
        logger.warning(f"[Auth] Verification email dispatch failed (non-fatal): {e}")

    resp = schemas.UserResponse.model_validate(created)
    resp.email_verification_required = bool(settings.REQUIRE_EMAIL_VERIFICATION)
    return resp


@router.post(
    "/verify-email",
    dependencies=[Depends(rate_limit_by_ip("auth_verify_email", max_requests=15, window_seconds=300))],
)
def verify_email(request: schemas.VerifyEmailRequest, db: Session = Depends(deps.get_db)):
    normalized_email = request.email.strip().lower()
    user = crud.get_user_by_email(db, email=normalized_email)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_email_verified:
        return {"message": "Email already verified"}

    if not _verify_and_consume_email_otp(normalized_email, request.code):
        raise HTTPException(status_code=400, detail="Invalid or expired verification code")

    user.is_email_verified = True
    db.commit()
    return {"message": "Email verified successfully"}


@router.post(
    "/resend-verification",
    dependencies=[Depends(rate_limit_by_ip("auth_resend_otp", max_requests=5, window_seconds=300))],
)
async def resend_verification(request: schemas.ResendVerificationRequest, db: Session = Depends(deps.get_db)):
    normalized_email = request.email.strip().lower()
    user = crud.get_user_by_email(db, email=normalized_email)
    if not user or user.is_email_verified:
        return {"message": "If the account exists and is unverified, a verification code has been sent."}

    otp_code = generate_numeric_otp(6)
    _store_email_otp(normalized_email, otp_code)
    try:
        await email_utils.send_verification_email(normalized_email, otp_code)
    except Exception as e:
        logger.warning(f"[Auth] Resend verification email failed: {e}")
    return {"message": "If the account exists and is unverified, a verification code has been sent."}


@router.post(
    "/login",
    response_model=schemas.Token,
    dependencies=[Depends(rate_limit_by_ip("auth_login", max_requests=20, window_seconds=60))],
)
def login(
    user_credentials: OAuth2PasswordRequestForm = Depends(),
    x_2fa_code: Optional[str] = Header(default=None, alias="X-2FA-Code"),
    otp_code: Optional[str] = Form(default=None),
    db: Session = Depends(deps.get_db),
):
    # Swagger Form 'username' field maps to email
    user = crud.get_user_by_email(db, email=user_credentials.username.strip().lower())

    if user and not user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account uses Google Sign-In. Please continue with Google or use Forgot Password to set a password.",
        )

    if not user or not security.verify_password(user_credentials.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid Credentials",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is suspended or inactive",
        )

    if settings.REQUIRE_EMAIL_VERIFICATION and not user.is_email_verified and not user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="EMAIL_NOT_VERIFIED: Please verify your email address before logging in.",
        )

    if getattr(user, "is_2fa_enabled", False) and getattr(user, "totp_secret_encrypted", None):
        provided_code = (x_2fa_code or otp_code or "").strip()
        if not provided_code:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="2FA_REQUIRED",
            )
        try:
            secret = security.decrypt_key(user.totp_secret_encrypted)
        except Exception:
            raise HTTPException(status_code=500, detail="2FA configuration error")
        if not verify_totp_code(secret, provided_code):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="INVALID_2FA_CODE",
            )

    access_token = security.create_access_token(
        data={"sub": user.email, "user_id": user.id, "is_superuser": bool(user.is_superuser)}
    )
    refresh_token = security.create_refresh_token(data={"sub": user.email})
    touch_user_presence_sync(user.id, force=True)
    emit_user_log_sync(user.id, "Account", "INFO", "User signed in (password)", source="api")

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
    }


def _issue_session_tokens(user: models.User) -> dict:
    access_token = security.create_access_token(
        data={"sub": user.email, "user_id": user.id, "is_superuser": bool(user.is_superuser)}
    )
    refresh_token = security.create_refresh_token(data={"sub": user.email})
    touch_user_presence_sync(user.id, force=True)
    emit_user_log_sync(user.id, "Account", "INFO", "User signed in (Google SSO)", source="api")
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
    }


@router.get("/sso-config")
def get_sso_config():
    """Return public OAuth client configuration for the login & registration modals."""
    client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    secret_configured = bool((settings.GOOGLE_CLIENT_SECRET or "").strip())
    return {
        "google_enabled": bool(client_id),
        "google_client_id": client_id,
        "google_code_flow_ready": bool(client_id and secret_configured),
    }


@router.post(
    "/google",
    dependencies=[Depends(rate_limit_by_ip("auth_google", max_requests=20, window_seconds=60))],
)
async def google_sso_login(
    payload: schemas.GoogleAuthRequest,
    x_2fa_code: Optional[str] = Header(default=None, alias="X-2FA-Code"),
    db: Session = Depends(deps.get_db),
):
    """
    Authenticate or register a user via Google Identity Services (GIS) Popup Flow.
    Exchanges single-use authorization `code` (redirect_uri='postmessage') or verifies an ID token `credential`.
    """
    client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    client_secret = (settings.GOOGLE_CLIENT_SECRET or "").strip()
    if not client_id:
        raise HTTPException(
            status_code=503,
            detail="Google SSO is not configured on the server yet. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
        )

    raw_id_token: Optional[str] = (payload.credential or "").strip() or None

    if payload.code:
        if not client_secret:
            raise HTTPException(
                status_code=503,
                detail="GOOGLE_CLIENT_SECRET is missing on the server. Add it to .env to complete Google authorization code exchange.",
            )
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                token_resp = await client.post(
                    "https://oauth2.googleapis.com/token",
                    data={
                        "code": payload.code.strip(),
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "redirect_uri": "postmessage",
                        "grant_type": "authorization_code",
                    },
                )
        except Exception as exc:
            logger.warning(f"[Google SSO] Token exchange request failed: {exc}")
            raise HTTPException(status_code=502, detail="Unable to reach Google authentication servers. Please try again.")

        try:
            token_json = token_resp.json() if token_resp.content else {}
        except ValueError:
            token_json = {}
        if token_resp.status_code != 200 or not token_json.get("id_token"):
            err_desc = token_json.get("error_description") or token_json.get("error") or "Google authorization failed"
            logger.warning(f"[Google SSO] Token exchange error ({token_resp.status_code}): {err_desc}")
            raise HTTPException(status_code=401, detail=f"Google Sign-In failed: {err_desc}")
        raw_id_token = token_json["id_token"]

    if not raw_id_token:
        raise HTTPException(status_code=400, detail="Missing Google authorization code or credential.")

    try:
        idinfo = await asyncio.to_thread(
            google_id_token.verify_oauth2_token,
            raw_id_token,
            google_requests.Request(),
            client_id,
        )
    except Exception as exc:
        logger.warning(f"[Google SSO] ID token verification failed: {exc}")
        raise HTTPException(status_code=401, detail="Invalid or expired Google credential.")

    if idinfo.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        raise HTTPException(status_code=401, detail="Invalid Google token issuer.")

    if not idinfo.get("email_verified"):
        raise HTTPException(status_code=403, detail="Your Google account email must be verified to sign in.")

    google_sub = str(idinfo.get("sub") or "").strip()
    email = str(idinfo.get("email") or "").strip().lower()
    if not google_sub or not email:
        raise HTTPException(status_code=400, detail="Google profile did not return required account identifiers.")

    full_name = str(idinfo.get("name") or email.split("@")[0]).strip()
    avatar_url = str(idinfo.get("picture") or "").strip() or None

    user = crud.get_user_by_google_sub(db, google_sub=google_sub)
    if not user:
        user = crud.get_user_by_email(db, email=email)
        if user:
            # Safely link existing local account to Google (verified email guaranteed above)
            user.google_sub = google_sub
            user.is_email_verified = True
            user.auth_provider = "both" if user.hashed_password else "google"
            if not user.full_name:
                user.full_name = full_name
            if avatar_url and not user.avatar_url:
                user.avatar_url = avatar_url
            db.commit()
            db.refresh(user)
        else:
            user = crud.create_google_user(
                db=db,
                email=email,
                full_name=full_name,
                google_sub=google_sub,
                avatar_url=avatar_url,
            )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is suspended or inactive",
        )

    if getattr(user, "is_2fa_enabled", False) and getattr(user, "totp_secret_encrypted", None):
        provided_code = (x_2fa_code or payload.otp_code or "").strip()
        if not provided_code:
            jti = uuid.uuid4().hex
            challenge_token = security.create_token(
                data={"sub": user.email, "user_id": user.id, "type": "google_2fa", "jti": jti},
                expires_delta=timedelta(minutes=5),
            )
            return {
                "requires_2fa": True,
                "challenge_token": challenge_token,
            }
        try:
            secret = security.decrypt_key(user.totp_secret_encrypted)
        except Exception:
            raise HTTPException(status_code=500, detail="2FA configuration error")
        if not verify_totp_code(secret, provided_code):
            raise HTTPException(status_code=403, detail="INVALID_2FA_CODE")

    return _issue_session_tokens(user)


@router.post(
    "/google/verify-2fa",
    response_model=schemas.Token,
    dependencies=[Depends(rate_limit_by_ip("auth_google_2fa", max_requests=20, window_seconds=60))],
)
def verify_google_2fa(
    payload: schemas.GoogleTwoFactorVerifyRequest,
    db: Session = Depends(deps.get_db),
):
    """Complete Google SSO login for 2FA-enabled accounts using the short-lived challenge token."""
    token_data = security.verify_token(payload.challenge_token)
    if not token_data or token_data.get("type") != "google_2fa":
        raise HTTPException(status_code=401, detail="Google 2FA session expired. Please sign in with Google again.")

    jti = token_data.get("jti")
    used_key = f"used_google_2fa:{jti}" if jti else None
    r = None
    if used_key:
        try:
            r = utils.get_redis_client()
            if r.get(used_key):
                raise HTTPException(status_code=401, detail="2FA challenge already used. Please sign in with Google again.")
        except HTTPException:
            raise
        except Exception:
            r = None

    user = crud.get_user_by_email(db, email=str(token_data.get("sub") or "").strip().lower())
    if not user or not user.is_active:
        raise HTTPException(status_code=403, detail="Account unavailable")

    if not getattr(user, "is_2fa_enabled", False) or not getattr(user, "totp_secret_encrypted", None):
        if r is not None and used_key:
            try:
                r.set(used_key, "1", ex=300)
            except Exception:
                pass
        return _issue_session_tokens(user)

    try:
        secret = security.decrypt_key(user.totp_secret_encrypted)
    except Exception:
        raise HTTPException(status_code=500, detail="2FA configuration error")

    if not verify_totp_code(secret, payload.otp_code.strip()):
        raise HTTPException(status_code=403, detail="INVALID_2FA_CODE")

    if r is not None and used_key:
        try:
            r.set(used_key, "1", ex=300)
        except Exception:
            pass

    return _issue_session_tokens(user)


@router.post("/2fa/setup", response_model=schemas.TwoFactorSetupResponse)
def setup_2fa(
    current_user: models.User = Depends(deps.get_current_user),
):
    """Generate a new TOTP secret and otpauth URI (stored temporarily in Redis until verified)."""
    secret = generate_totp_secret()
    encrypted_pending = security.encrypt_key(secret)
    try:
        r = utils.get_redis_client()
        r.set(f"pending_2fa:{current_user.id}", encrypted_pending, ex=600)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Redis required for 2FA setup: {e}")

    return {
        "secret": secret,
        "otpauth_uri": build_otpauth_uri(current_user.email, secret, issuer=settings.PROJECT_NAME),
    }


@router.post("/2fa/enable")
def enable_2fa(
    payload: schemas.TwoFactorVerifyRequest,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Verify the authenticator 6-digit code and permanently activate 2FA for the user."""
    try:
        r = utils.get_redis_client()
        pending_key = f"pending_2fa:{current_user.id}"
        encrypted_pending = r.get(pending_key)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"2FA verification unavailable: {e}")

    if not encrypted_pending:
        raise HTTPException(status_code=400, detail="2FA setup session expired. Please restart setup.")

    if isinstance(encrypted_pending, bytes):
        encrypted_pending = encrypted_pending.decode("utf-8")

    secret = security.decrypt_key(encrypted_pending)
    if not verify_totp_code(secret, payload.code):
        raise HTTPException(status_code=400, detail="Invalid 6-digit authenticator code")

    current_user.totp_secret_encrypted = encrypted_pending
    current_user.is_2fa_enabled = True
    db.commit()
    try:
        r.delete(pending_key)
    except Exception:
        pass
    return {"message": "Two-Factor Authentication enabled successfully", "is_2fa_enabled": True}


@router.post("/2fa/disable")
def disable_2fa(
    payload: schemas.TwoFactorDisableRequest,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Disable 2FA after verifying account password (when set) and current TOTP code."""
    if current_user.hashed_password and not security.verify_password(payload.password, current_user.hashed_password):
        raise HTTPException(status_code=403, detail="Invalid password")

    if current_user.is_2fa_enabled and current_user.totp_secret_encrypted:
        secret = security.decrypt_key(current_user.totp_secret_encrypted)
        if not verify_totp_code(secret, payload.code):
            raise HTTPException(status_code=403, detail="Invalid 2FA code")

    current_user.is_2fa_enabled = False
    current_user.totp_secret_encrypted = None
    db.commit()
    return {"message": "Two-Factor Authentication disabled", "is_2fa_enabled": False}


@router.post(
    "/refresh-token",
    response_model=schemas.Token,
    # Generous IP headroom for multi-tab/multi-monitor/NAT/proxy SaaS users;
    # per-account rate limiting is enforced below once the token is verified.
    dependencies=[Depends(rate_limit_by_ip("auth_refresh", max_requests=120, window_seconds=60))],
)
def refresh_access_token(token_data: dict, response: Response, db: Session = Depends(deps.get_db)):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    refresh_token = token_data.get("refresh_token")
    if not refresh_token:
        raise HTTPException(status_code=400, detail="Refresh token missing")

    payload = security.verify_token(refresh_token)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token")

    token_type = payload.get("type")
    if token_type is not None and token_type != "refresh":
        raise HTTPException(status_code=401, detail="Invalid token type for refresh")

    email = payload.get("sub")
    if not email:
        raise HTTPException(status_code=401, detail="Invalid refresh token subject")

    enforce_rate_limit("auth_refresh_user", str(email).strip().lower(), max_requests=40, window_seconds=60)

    user = crud.get_user_by_email(db, email=email)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive")

    new_access_token = security.create_access_token(
        data={"sub": user.email, "user_id": user.id, "is_superuser": bool(user.is_superuser)}
    )
    touch_user_presence_sync(user.id, force=True)

    return {
        "access_token": new_access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
    }


@router.post("/heartbeat", response_model=schemas.HeartbeatResponse)
def session_heartbeat(current_user: models.User = Depends(deps.get_current_user)):
    """Lightweight authenticated keep-alive endpoint to track real-time user online presence."""
    enforce_rate_limit("auth_heartbeat_user", str(current_user.id), max_requests=30, window_seconds=60)
    touch_user_presence_sync(current_user.id, force=True)
    return {
        "status": "online",
        "user_id": current_user.id,
        "ttl_seconds": ONLINE_TTL_SECONDS,
    }


@router.post(
    "/logout",
    response_model=schemas.LogoutResponse,
    dependencies=[Depends(rate_limit_by_ip("auth_logout", max_requests=60, window_seconds=60))],
)
def logout_session(
    authorization: Optional[str] = Header(default=None),
    payload_body: Optional[schemas.LogoutRequest] = Body(default=None),
    db: Session = Depends(deps.get_db),
):
    """Mark the current user offline immediately on explicit logout (idempotent)."""
    raw_token: Optional[str] = None
    if authorization:
        parts = authorization.split()
        if len(parts) == 2 and parts[0].lower() == "bearer":
            raw_token = parts[1].strip()
    if not raw_token and payload_body is not None and payload_body.access_token:
        raw_token = payload_body.access_token.strip()

    if raw_token:
        decoded = security.verify_token(raw_token)
        if decoded:
            uid = decoded.get("user_id")
            if uid is None and decoded.get("sub"):
                u = crud.get_user_by_email(db, email=str(decoded["sub"]).strip().lower())
                uid = u.id if u else None
            if uid is not None:
                mark_user_offline_sync(uid)

    return {"status": "logged_out"}


@router.post(
    "/forgot-password",
    dependencies=[Depends(rate_limit_by_ip("auth_forgot_password", max_requests=5, window_seconds=300))],
)
async def forgot_password(request: schemas.ForgotPasswordRequest, db: Session = Depends(deps.get_db)):
    import uuid
    user = crud.get_user_by_email(db, email=request.email.strip().lower())
    if not user:
        return {"message": "If the email exists, a reset link has been sent."}

    reset_token = security.create_token(
        data={"sub": user.email, "type": "reset", "jti": uuid.uuid4().hex},
        expires_delta=timedelta(minutes=15),
    )

    await email_utils.send_reset_email(request.email, reset_token)

    return {"message": "If the email exists, a reset link has been sent."}


@router.post(
    "/reset-password",
    dependencies=[Depends(rate_limit_by_ip("auth_reset_password", max_requests=10, window_seconds=300))],
)
def reset_password(request: schemas.ResetPasswordRequest, db: Session = Depends(deps.get_db)):
    import hashlib
    payload = security.verify_token(request.token)
    if not payload or payload.get("type") != "reset":
        raise HTTPException(status_code=400, detail="Invalid or expired token")

    # Enforce single-use reset token via Redis replay cache
    token_id = payload.get("jti") or hashlib.sha256(request.token.encode("utf-8")).hexdigest()
    used_key = f"used_reset_token:{token_id}"
    try:
        r = utils.get_redis_client()
        if r.get(used_key):
            raise HTTPException(status_code=400, detail="Reset token has already been used")
    except HTTPException:
        raise
    except Exception:
        r = None

    email = payload.get("sub")
    user = crud.update_user_password(db, email, request.new_password)

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if r is not None:
        try:
            r.set(used_key, "1", ex=900)
        except Exception:
            pass

    return {"message": "Password has been reset successfully. Please login with new password."}
