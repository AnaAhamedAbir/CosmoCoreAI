import math
import time
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app import models
from app.api import deps
from app.db.session import get_db

router = APIRouter()


@router.post("/{model_id}/predict")
def predict_signal(
    model_id: str,
    payload: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Generate a live trading signal based on a specific price point and registered ML model.
    """
    raw_price_point = payload.get("price_point")
    if raw_price_point is None:
        raise HTTPException(status_code=400, detail="price_point is required")

    try:
        price_point = float(raw_price_point)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="price_point must be a valid number")

    if not math.isfinite(price_point) or price_point <= 0:
        raise HTTPException(status_code=400, detail="price_point must be a finite positive number")

    db_model = db.query(models.CustomMLModel).filter(
        models.CustomMLModel.id == model_id,
        models.CustomMLModel.user_id == current_user.id,
    ).first()

    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    symbol_override = payload.get("symbol")

    try:
        from app.services.ml_predictor import predict

        result = predict(
            model_id=model_id,
            symbol_override=symbol_override,
            db=db,
            sequence_length=1,
            price_point=price_point,
        )
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except (ValueError, TypeError) as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

    metrics = {
        "confidence_score": round(float(result.get("confidence", 0) or 0) * 100, 1),
        "features_used": result.get("features_used", 0),
        "dataset_type": result.get("dataset_type", "unknown"),
        "algorithm": result.get("algorithm", "unknown"),
    }

    response_data = {
        "model_id": model_id,
        "model_name": db_model.name,
        "price_point": result.get("price", price_point),
        "signal": result.get("signal", "HOLD"),
        "entry_price": result.get("price", price_point),
        "metrics": metrics,
        "timestamp": time.time(),
    }

    if "sl" in result:
        response_data["sl"] = result["sl"]
    if "tp" in result:
        response_data["tp"] = result["tp"]
    if "predicted_return" in result:
        response_data["predicted_return"] = result["predicted_return"]

    return response_data
