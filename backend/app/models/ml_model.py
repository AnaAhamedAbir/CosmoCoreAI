from sqlalchemy import Column, String, Float, DateTime, ForeignKey, Enum, Integer, JSON, Index, text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
import enum

from app.db.base_class import Base

class ModelStatus(str, enum.Enum):
    PROCESSING = "Processing"
    READY = "Ready"
    ERROR = "Error"

class CustomMLModel(Base):
    __tablename__ = "custom_ml_models"
    __table_args__ = (
        Index("ix_custom_ml_models_user_market", "user_id", "market_type"),
    )

    id = Column(String, primary_key=True, index=True)
    name = Column(String, index=True, nullable=False)
    model_type = Column(String, nullable=False) # e.g. LSTM, ARIMA, Random Forest
    market_type = Column(String, default='crypto', server_default='crypto', nullable=False) # e.g. crypto, forex, stocks
    active_version_id = Column(
        String,
        ForeignKey("model_versions.id", use_alter=True, name="fk_active_version_id", ondelete="SET NULL"),
        nullable=True,
    )
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    
    is_auto_retrain = Column(Integer, default=0, server_default=text("0")) # 0 = False, 1 = True (Using Integer for SQLite compatibility if needed, or Boolean)
    retrain_interval_hours = Column(Integer, default=6, server_default=text("6"))
    data_lookback_hours = Column(Float, default=6.0, server_default=text("6.0"))
    
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    versions = relationship("ModelVersion", back_populates="model", cascade="all, delete-orphan", foreign_keys="ModelVersion.model_id")
    user = relationship("User", back_populates="custom_models")


class ModelVersion(Base):
    __tablename__ = "model_versions"

    id = Column(String, primary_key=True, index=True)
    model_id = Column(String, ForeignKey("custom_ml_models.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Float, nullable=False)
    file_path = Column(String, nullable=False)
    upload_date = Column(DateTime(timezone=True), server_default=func.now())
    status = Column(Enum(ModelStatus), default=ModelStatus.PROCESSING)
    description = Column(String, nullable=True)
    accuracy = Column(Float, nullable=True)
    f1_score = Column(Float, nullable=True)
    latency = Column(Float, nullable=True)
    explainability = Column(JSON, nullable=True)
    dataset_path = Column(String, nullable=True) # For DVC
    metadata_path = Column(String, nullable=True) # For custom uploaded metadata.json

    model = relationship("CustomMLModel", back_populates="versions", foreign_keys=[model_id])

    @property
    def features(self):
        import os
        import json

        candidates = []
        if self.metadata_path:
            candidates.append(self.metadata_path)
        if self.file_path:
            stem, _ = os.path.splitext(self.file_path)
            candidates.append(f"{stem}.json")
            parent_dir = os.path.dirname(self.file_path)
            if parent_dir:
                candidates.append(os.path.join(parent_dir, "metadata.json"))

        for meta_path in candidates:
            if not meta_path or not os.path.isfile(meta_path):
                continue
            try:
                with open(meta_path, "r", encoding="utf-8") as f:
                    meta = json.load(f)
                if isinstance(meta, dict):
                    feats = meta.get("features")
                    if isinstance(feats, list):
                        return [str(item) for item in feats]
            except Exception:
                continue
        return []
