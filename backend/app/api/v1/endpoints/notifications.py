import secrets
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.api.deps import get_db, get_current_user
from app.schemas.notification import NotificationSettingsCreate, NotificationSettingsUpdate, NotificationSettingsResponse
from app.models.notification import NotificationSettings
from app.models import User
from app.services.notification import NotificationService
from app.utils import get_redis_client

router = APIRouter()

TELEGRAM_CONNECT_TOKEN_PREFIX = "tg:connect_token:"
TELEGRAM_CONNECT_TOKEN_TTL_SECONDS = 900  # 15 minutes, single-use

@router.get("/settings", response_model=NotificationSettingsResponse)
def get_notification_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    settings = db.query(NotificationSettings).filter(NotificationSettings.user_id == current_user.id).first()
    if not settings:
        # Return default disabled settings if none exist
        return NotificationSettingsResponse(
            user_id=current_user.id,
            telegram_bot_token=None,
            telegram_chat_id=None,
            is_enabled=False,
            created_at=None # This might need handling in schema if validation is strict, but Pydantic handles optional
        )
    return settings

@router.post("/settings", response_model=NotificationSettingsResponse)
def update_notification_settings(
    settings_in: NotificationSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    settings = db.query(NotificationSettings).filter(NotificationSettings.user_id == current_user.id).first()
    
    update_data = settings_in.model_dump(exclude_unset=True)
    for field in ("telegram_chat_id", "telegram_bot_token"):
        if field in update_data and (update_data[field] == "" or update_data[field] is None):
            update_data[field] = None

    # Multi-tenant SaaS isolation: only platform superusers may subscribe to infrastructure logs/errors
    if not getattr(current_user, "is_superuser", False):
        update_data["alert_server_errors"] = False
        update_data["broadcast_live_logs"] = False

    if not settings:
        settings = NotificationSettings(user_id=current_user.id, **update_data)
        db.add(settings)
    else:
        for field, value in update_data.items():
            setattr(settings, field, value)
            
    db.commit()
    db.refresh(settings)
    NotificationService.invalidate_user_cache(current_user.id)
    return settings

@router.post("/test")
async def send_test_notification(
    settings_in: NotificationSettingsCreate,
    current_user: User = Depends(get_current_user)
):
    from app.core.config import settings
    bot_token = settings_in.telegram_bot_token
    
    if getattr(settings_in, 'use_master_bot', False):
        if not settings.TELEGRAM_MASTER_BOT_TOKEN:
            raise HTTPException(status_code=400, detail="Master bot is not configured on the server")
        bot_token = settings.TELEGRAM_MASTER_BOT_TOKEN
        
    if not bot_token or not settings_in.telegram_chat_id:
         raise HTTPException(status_code=400, detail="Bot token and Chat ID are required")

    success, message = await NotificationService.force_send_message(
        bot_token=bot_token,
        chat_id=settings_in.telegram_chat_id,
        message="🔔 Test Notification from CosmoQuantAI"
    )
    
    if not success:
        raise HTTPException(status_code=400, detail=f"Failed to send message: {message}")
        
    return {"status": "success", "message": "Test notification sent"}

@router.get("/connect-link")
def get_telegram_connect_link(
    current_user: User = Depends(get_current_user)
):
    from app.core.config import settings
    bot_username = settings.TELEGRAM_MASTER_BOT_USERNAME
    if not bot_username:
        raise HTTPException(status_code=400, detail="Master bot username is not configured")
    
    # Remove @ if it exists
    if bot_username.startswith("@"):
        bot_username = bot_username[1:]

    # Generate a cryptographically random, single-use, time-limited token in Redis
    # (prevents predictable /start user_<id> Telegram account hijacking in multi-tenant SaaS)
    token = secrets.token_urlsafe(24)
    try:
        redis_client = get_redis_client()
        redis_client.setex(
            f"{TELEGRAM_CONNECT_TOKEN_PREFIX}{token}",
            TELEGRAM_CONNECT_TOKEN_TTL_SECONDS,
            str(current_user.id),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Could not initialize Telegram connection token: {exc}",
        )

    payload = f"link_{token}"
    link = f"https://t.me/{bot_username}?start={payload}"
    return {"link": link, "expires_in_seconds": TELEGRAM_CONNECT_TOKEN_TTL_SECONDS}

@router.post("/disconnect", response_model=NotificationSettingsResponse)
def disconnect_telegram(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    settings = db.query(NotificationSettings).filter(NotificationSettings.user_id == current_user.id).first()
    if settings:
        settings.telegram_chat_id = None
        settings.telegram_bot_token = None
        settings.use_master_bot = False
        settings.is_enabled = False
        db.commit()
        db.refresh(settings)
        NotificationService.invalidate_user_cache(current_user.id)
        return settings
    return NotificationSettingsResponse(
        user_id=current_user.id,
        telegram_bot_token=None,
        telegram_chat_id=None,
        is_enabled=False
    )


