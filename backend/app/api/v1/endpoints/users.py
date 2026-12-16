from typing import List, Optional
from fastapi import APIRouter, Depends, File, UploadFile, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from app import crud, models, schemas
from app.api import deps
import shutil
import os
from app.services.exchange_balance_service import fetch_all_exchange_balances, sync_user_balance
from app.services.api_key_health_service import run_api_key_health_check
from app.services.account_risk_guard import account_risk_guard
from app.core.security import decrypt_key
from app.core.redis import redis_manager
from app.core.quotas import check_exchange_quota, get_user_quota_summary
from app.services.exchange_pool import invalidate as invalidate_exchange_pool

router = APIRouter()


class ApiKeyTestRequest(BaseModel):
    exchange: str
    api_key: str
    secret_key: str
    passphrase: Optional[str] = None


class RiskGuardUpdateRequest(BaseModel):
    enabled: Optional[bool] = None
    daily_max_loss_usd: Optional[float] = None
    action_on_breach: Optional[str] = None
    block_new_starts: Optional[bool] = None
    include_paper_trades: Optional[bool] = None


class RiskGuardResetRequest(BaseModel):
    reset_daily_pnl: bool = True

_ALLOWED_AVATAR_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
_MAX_AVATAR_BYTES = 5 * 1024 * 1024  # 5 MB

def _is_valid_image_bytes(data: bytes) -> bool:
    if len(data) < 12:
        return False
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return True
    if data.startswith(b"\xff\xd8\xff"):
        return True
    if data.startswith((b"GIF87a", b"GIF89a")):
        return True
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return True
    return False

@router.post("/me/avatar", response_model=schemas.UserResponse)
def upload_avatar(
    file: UploadFile = File(...),
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db)
):
    from app.core.storage_isolation import ensure_within_directory

    # Strict content-type & extension whitelist (blocks .html / .svg Stored XSS)
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")
    if file.content_type.lower() == "image/svg+xml":
        raise HTTPException(status_code=400, detail="SVG avatars are not allowed")

    file_extension = os.path.splitext(file.filename or "")[1].lower()
    if file_extension not in _ALLOWED_AVATAR_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Unsupported image format. Use PNG, JPG, WEBP, or GIF.")

    content = file.file.read(_MAX_AVATAR_BYTES + 1)
    if len(content) > _MAX_AVATAR_BYTES:
        raise HTTPException(status_code=413, detail="Avatar image must be 5MB or smaller")
    if not _is_valid_image_bytes(content):
        raise HTTPException(status_code=400, detail="Invalid or corrupted image file")

    avatar_dir = os.path.join("static", "avatars")
    os.makedirs(avatar_dir, exist_ok=True)

    filename = f"user_{int(current_user.id)}{file_extension}"
    file_path = ensure_within_directory(avatar_dir, os.path.join(avatar_dir, filename))

    try:
        with open(file_path, "wb") as buffer:
            buffer.write(content)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not upload file: {str(e)}")

    avatar_url = f"/static/avatars/{filename}"
    current_user.avatar_url = avatar_url

    db.commit()
    db.refresh(current_user)
    return current_user

@router.post("/api-keys", response_model=schemas.ApiKeyResponse)
async def add_api_key(
    api_key_data: schemas.ApiKeyCreate, 
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db)
):
    check_exchange_quota(db, current_user)
    created = crud.create_user_api_key(db=db, api_key=api_key_data, user_id=current_user.id)
    from app.api.v1.endpoints.portfolio import invalidate_user_portfolio_cache
    await invalidate_user_portfolio_cache(current_user.id, api_key_id=getattr(created, "id", None))
    return created

@router.get("/api-keys", response_model=List[schemas.ApiKeyResponse])
def read_api_keys(
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db)
):
    return crud.get_user_api_keys(db=db, user_id=current_user.id)

@router.post("/api-keys/test")
async def test_api_key_credentials(
    payload: ApiKeyTestRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    1-Click pre-save API key health & permission check (Read, Spot, Futures,
    Withdraw-OFF safety, Hedge/One-Way mode, latency).
    """
    return await run_api_key_health_check(
        exchange_id=payload.exchange,
        api_key=payload.api_key,
        secret=payload.secret_key,
        passphrase=payload.passphrase,
    )


@router.post("/api-keys/{key_id}/health")
async def check_saved_api_key_health(
    key_id: int,
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db),
):
    """
    1-Click live health & permission verification for an existing saved exchange key.
    """
    key_row = (
        db.query(models.ApiKey)
        .filter(models.ApiKey.id == key_id, models.ApiKey.user_id == current_user.id)
        .first()
    )
    if not key_row:
        raise HTTPException(status_code=404, detail="API Key not found")

    try:
        plain_api_key = decrypt_key(key_row.api_key)
        plain_secret = decrypt_key(key_row.secret_key)
        plain_passphrase = decrypt_key(key_row.passphrase) if getattr(key_row, "passphrase", None) else None
    except Exception:
        return {
            "ok": False,
            "exchange": (key_row.exchange or "").lower(),
            "latency_ms": 0,
            "usdt_balance": None,
            "position_mode": None,
            "permissions": {},
            "security_status": "error",
            "warnings": [],
            "error_code": "decryption_failed",
            "error": "Could not decrypt stored credentials. Delete and reconnect this API key.",
        }

    return await run_api_key_health_check(
        exchange_id=key_row.exchange,
        api_key=plain_api_key,
        secret=plain_secret,
        passphrase=plain_passphrase,
    )


@router.delete("/api-keys/{key_id}")
async def delete_api_key(
    key_id: int,
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db)
):
    success = crud.delete_user_api_key(db=db, key_id=key_id, user_id=current_user.id)
    if not success:
        raise HTTPException(status_code=404, detail="API Key not found")
    try:
        await invalidate_exchange_pool(key_id)
    except Exception:
        pass
    from app.api.v1.endpoints.portfolio import invalidate_user_portfolio_cache
    await invalidate_user_portfolio_cache(current_user.id, api_key_id=key_id)
    return {"message": "API Key deleted successfully"}


@router.get("/exchange-balance")
async def get_exchange_balances(
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db)
):
    """
    User-এর সকল connected exchange থেকে real-time balance fetch করো।
    Returns per-exchange breakdown with total USDT.
    """
    try:
        balances = await fetch_all_exchange_balances(db=db, user_id=current_user.id)
        return balances
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Balance fetch failed: {str(e)}")


@router.post("/sync-balance")
async def sync_balance(
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db)
):
    """
    সমস্ত exchange balance sum করে user.balance DB-তে update করো।
    Dashboard-এর Total Equity এই value থেকে আসে।
    """
    try:
        new_balance = await sync_user_balance(db=db, user_id=current_user.id)
        return {
            "success": True,
            "new_balance": new_balance,
            "message": f"Balance synced: ${new_balance:,.2f} USDT"
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Sync failed: {str(e)}")

@router.get("/risk-guard")
def get_account_risk_guard(
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db),
):
    """Return Account-Level Daily Max Loss Kill-Switch config + live UTC daily PnL & breach status."""
    return account_risk_guard.get_status(current_user.id, db=db)


@router.put("/risk-guard")
def update_account_risk_guard(
    payload: RiskGuardUpdateRequest,
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db),
):
    """Update Account-Level Daily Max Loss Kill-Switch configuration."""
    updates = payload.model_dump(exclude_unset=True) if hasattr(payload, "model_dump") else payload.dict(exclude_unset=True)
    account_risk_guard.update_config(current_user.id, updates, db=db)
    return account_risk_guard.get_status(current_user.id, db=db)


@router.post("/risk-guard/reset")
def reset_account_risk_guard(
    payload: Optional[RiskGuardResetRequest] = None,
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db),
):
    """Manually reset a tripped Account Kill-Switch so the user can intentionally resume trading."""
    reset_daily = payload.reset_daily_pnl if payload is not None else True
    return account_risk_guard.reset_kill_switch(
        current_user.id,
        reset_daily_pnl=reset_daily,
        db=db,
    )


@router.get("/me", response_model=schemas.UserResponse)
def read_users_me(current_user: models.User = Depends(deps.get_current_user)):
    return current_user


_ALLOWED_DISPLAY_CURRENCIES = {"USD", "USDT", "BDT", "EUR", "GBP"}


@router.put("/me", response_model=schemas.UserResponse)
def update_users_me(
    profile_update: schemas.UserProfileUpdate,
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db),
):
    """Persist editable profile and localization fields for the authenticated user."""
    if profile_update.full_name is not None:
        cleaned = profile_update.full_name.strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Full name cannot be empty")
        current_user.full_name = cleaned

    if profile_update.timezone is not None:
        tz_clean = profile_update.timezone.strip()
        if not tz_clean or len(tz_clean) > 64:
            raise HTTPException(status_code=400, detail="Invalid timezone")
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
        try:
            ZoneInfo(tz_clean)
        except (ZoneInfoNotFoundError, KeyError, ValueError):
            raise HTTPException(status_code=400, detail=f"Unsupported timezone: {tz_clean}")
        current_user.timezone = tz_clean

    if profile_update.currency is not None:
        cur_clean = profile_update.currency.strip().upper()
        if cur_clean not in _ALLOWED_DISPLAY_CURRENCIES:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported currency: {cur_clean}. Allowed: {', '.join(sorted(_ALLOWED_DISPLAY_CURRENCIES))}",
            )
        current_user.currency = cur_clean

    db.commit()
    db.refresh(current_user)
    return current_user


@router.get("/me/usage")
def read_my_plan_usage(
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db),
):
    """Return current user's effective SaaS plan tier, usage counters, and limits."""
    return get_user_quota_summary(db, current_user)

@router.put("/me/security", response_model=schemas.UserResponse)
def update_user_security(
    security_update: schemas.UserSecurityUpdate,
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db)
):
    import ipaddress
    from app.core.middleware import invalidate_user_acl_cache

    next_ips = list(current_user.allowed_ips or [])
    if security_update.allowed_ips is not None:
        normalized_ips = []
        seen = set()
        for raw_ip in security_update.allowed_ips:
            entry = str(raw_ip or "").strip()
            if not entry:
                continue
            try:
                if "/" in entry:
                    canonical = str(ipaddress.ip_network(entry, strict=False))
                else:
                    canonical = str(ipaddress.ip_address(entry))
            except ValueError:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid IP address or CIDR block: {entry}",
                )
            if canonical not in seen:
                seen.add(canonical)
                normalized_ips.append(canonical)
        next_ips = normalized_ips

    next_enabled = (
        security_update.is_ip_whitelist_enabled
        if security_update.is_ip_whitelist_enabled is not None
        else bool(current_user.is_ip_whitelist_enabled)
    )

    if next_enabled and len(next_ips) == 0:
        raise HTTPException(
            status_code=400,
            detail="Add at least one valid IP address or CIDR block before enabling IP Whitelist.",
        )

    current_user.allowed_ips = next_ips
    current_user.is_ip_whitelist_enabled = next_enabled

    db.commit()
    db.refresh(current_user)
    invalidate_user_acl_cache(current_user.email)
    return current_user
