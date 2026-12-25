import json
import os
import threading
import time
from typing import Any, Dict, Optional

import joblib
import numpy as np
import pandas as pd

from app import models
from app.db.session import SessionLocal

RL_ALGORITHMS = {
    "PPO-RL",
    "SAC-RL",
    "A2C-RL",
    "DDPG-RL",
    "DQN-RL",
    "TD3-RL",
}

PYTORCH_ALGORITHMS = {
    "1D-CNN",
    "LSTM",
    "GRU",
    "DeepLOB",
    "TCN",
    "Transformer",
    "TabNet",
    "Auto-Encoder",
    "Liquid-NN",
    "Decision-Transformer",
}

NEXTGEN_ALGORITHMS = {
    "Mamba SSM",
    "KAN Network",
    "JEPA World Model",
    "Time-LLM",
    "TTFT",
    "GNN-RL",
    "SNN Liquid",
    "Sparse MoE Router",
}


def _resolve_artifact_path(path: Optional[str]) -> Optional[str]:
    """Resolve relative artifact paths safely against os.getcwd() (never hardcode /app)."""
    if not path:
        return None
    if os.path.isabs(path):
        return path
    return os.path.join(os.getcwd(), path)


def _find_companion_file(model_path: str, kind: str, metadata: Dict[str, Any]) -> Optional[str]:
    """Locate companion .scaler / .scaler_y / .pca artifact adjacent to model_path."""
    model_dir = os.path.dirname(model_path)
    base_name = os.path.splitext(os.path.basename(model_path))[0]
    ts_suffix = base_name.split("_")[-1] if "_" in base_name else ""

    candidates = []
    if kind == "scaler":
        meta_p = metadata.get("scaler_path")
        if meta_p:
            candidates.append(_resolve_artifact_path(meta_p))
        candidates.extend([
            f"{os.path.splitext(model_path)[0]}.scaler",
            os.path.join(model_dir, f"scaler_train_{ts_suffix}.pkl") if ts_suffix else None,
            os.path.join(model_dir, "model.scaler"),
            os.path.join(model_dir, "scaler.pkl"),
        ])
    elif kind == "scaler_y":
        meta_p = metadata.get("scaler_y_path")
        if meta_p:
            candidates.append(_resolve_artifact_path(meta_p))
        candidates.extend([
            f"{os.path.splitext(model_path)[0]}.scaler_y",
            os.path.join(model_dir, f"scaler_y_train_{ts_suffix}.pkl") if ts_suffix else None,
            os.path.join(model_dir, "model.scaler_y"),
            os.path.join(model_dir, "scaler_y.pkl"),
        ])
    elif kind == "pca":
        meta_p = metadata.get("pca_path")
        if meta_p:
            candidates.append(_resolve_artifact_path(meta_p))
        candidates.extend([
            f"{os.path.splitext(model_path)[0]}.pca",
            os.path.join(model_dir, f"pca_train_{ts_suffix}.pkl") if ts_suffix else None,
            os.path.join(model_dir, "model.pca"),
            os.path.join(model_dir, "pca.pkl"),
        ])

    for cand in candidates:
        if cand and os.path.isfile(cand):
            return cand
    return None


class LiveFeatureExtractor:
    """Stateless per-tick feature extractor applying saved PCA and feature scaler."""

    def __init__(
        self,
        metadata: Dict[str, Any],
        scaler: Any = None,
        pca_data: Optional[Dict[str, Any]] = None,
    ):
        self.metadata = dict(metadata)
        self.features = list(metadata.get("features") or [])
        self.target_columns = metadata.get("target_column", [])
        self.scaler = None if (isinstance(scaler, str) and scaler == "none") else scaler
        self.pca_data = (
            pca_data
            if isinstance(pca_data, dict) and "pca" in pca_data and "to_compress" in pca_data
            else None
        )

        # Backward compatibility: load scaler from metadata if caller didn't pass one
        if self.scaler is None and scaler is None:
            scaler_path = _resolve_artifact_path(metadata.get("scaler_path"))
            if scaler_path and os.path.isfile(scaler_path):
                try:
                    loaded = joblib.load(scaler_path)
                    if not (isinstance(loaded, str) and loaded == "none"):
                        self.scaler = loaded
                except Exception as e:
                    print(f"[LiveFeatureExtractor] Failed to load scaler: {e}")

    def process_tick(self, market_data: Dict[str, Any]) -> Optional[pd.DataFrame]:
        import warnings

        row: Dict[str, float] = {}
        raw_df = pd.DataFrame([market_data])

        # Apply saved PCA compression before assembling final feature vector
        pca_values: Dict[str, float] = {}
        if self.pca_data is not None:
            try:
                to_compress = self.pca_data["to_compress"]
                pca_obj = self.pca_data["pca"]
                pca_scaler = self.pca_data.get("scaler")
                pca_cols = self.pca_data.get("pca_cols") or [
                    f"PCA_Comp_{i + 1}" for i in range(getattr(pca_obj, "n_components_", 0))
                ]
                comp_row = {
                    col: float(market_data.get(col, 0.0) or 0.0)
                    for col in to_compress
                }
                comp_df = pd.DataFrame([comp_row], columns=to_compress).fillna(0.0)
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore")
                    x_comp = pca_scaler.transform(comp_df) if pca_scaler is not None else comp_df.values
                    x_pca = pca_obj.transform(x_comp)
                for idx, col in enumerate(pca_cols):
                    if idx < x_pca.shape[1]:
                        pca_values[col] = float(x_pca[0, idx])
            except Exception as e:
                print(f"[LiveFeatureExtractor] PCA transform error: {e}")

        for feature in self.features:
            if feature in pca_values:
                row[feature] = pca_values[feature]
            else:
                val = market_data.get(feature, 0.0)
                try:
                    fval = float(val) if val is not None else 0.0
                    row[feature] = fval if np.isfinite(fval) else 0.0
                except (TypeError, ValueError):
                    row[feature] = 0.0

        if not self.features:
            return raw_df

        df = pd.DataFrame([row], columns=self.features)

        if self.scaler is not None and hasattr(self.scaler, "transform"):
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore")
                    scaled_values = self.scaler.transform(df.values)
                df = pd.DataFrame(scaled_values, columns=df.columns)
            except Exception as e:
                print(f"[LiveFeatureExtractor] Scaling error: {e}")

        return df


class LivePyTorchModel:
    """Wrapper for classic DL, TimeSeriesTransformer, DualHeadModel(TCNModel), and Next-Gen .pt artifacts."""

    def __init__(
        self,
        pt_path: str,
        algorithm: str,
        input_size: int,
        out_size: int,
        prediction_target: str,
    ):
        import torch
        import torch.nn as nn
        from app.models.classic_dl_models import (
            CNN1D,
            DeepLOB,
            SimpleGRU,
            SimpleLSTM,
            StandardTransformer,
            TCN,
        )
        from app.services.advanced_ml.architectures import (
            AutoEncoder,
            LiquidNN,
            TCNModel,
            TabNetEncoder,
            TimeSeriesTransformer,
        )
        from app.services.mtl.wrapper import DualHeadModel

        self.algorithm = algorithm
        self.prediction_target = prediction_target
        self.is_nextgen_wrapper = False
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

        # Load checkpoint safely (supporting both state_dict and dill-pickled Next-Gen wrappers)
        loaded_obj = self._load_pt_artifact(pt_path, algorithm)

        if not isinstance(loaded_obj, dict):
            # Full serialized model or Next-Gen wrapper (e.g. MambaSSMModel, KANNetworkModel, etc.)
            self.model = loaded_obj
            self.is_nextgen_wrapper = hasattr(loaded_obj, "predict") and not isinstance(loaded_obj, nn.Module)
            if isinstance(self.model, nn.Module):
                self.model.eval()
                self.model.to(self.device)
            return

        state = loaded_obj
        is_dual_head = prediction_target == "multi_task" or any(
            k.startswith("base_model.") for k in state.keys()
        )
        prefix = "base_model." if is_dual_head else ""

        def _shape(suffix: str):
            t = state.get(prefix + suffix)
            return tuple(t.shape) if t is not None and hasattr(t, "shape") else None

        inferred_out = 64 if is_dual_head else out_size
        if not is_dual_head:
            for head_key in ("fc.weight", "fc2.weight", "output_head.weight", "linear.weight", "final_mapping.weight", "output_layer.weight"):
                shp = _shape(head_key)
                if shp:
                    inferred_out = shp[0]
                    break

        base_model: Optional[nn.Module] = None

        if algorithm == "LSTM":
            ih = _shape("lstm.weight_ih_l0")
            in_dim = ih[1] if ih else input_size
            hidden_dim = max(1, ih[0] // 4) if ih else 64
            num_layers = sum(1 for k in state.keys() if k.startswith(prefix + "lstm.weight_ih_l")) or 2
            base_model = SimpleLSTM(input_size=in_dim, hidden_size=hidden_dim, num_layers=num_layers, output_size=inferred_out)

        elif algorithm == "GRU":
            ih = _shape("gru.weight_ih_l0")
            in_dim = ih[1] if ih else input_size
            hidden_dim = max(1, ih[0] // 3) if ih else 64
            num_layers = sum(1 for k in state.keys() if k.startswith(prefix + "gru.weight_ih_l")) or 2
            base_model = SimpleGRU(input_size=in_dim, hidden_size=hidden_dim, num_layers=num_layers, output_size=inferred_out)

        elif algorithm == "1D-CNN":
            base_model = CNN1D(input_size=input_size, output_size=inferred_out)

        elif algorithm == "DeepLOB":
            ih = _shape("lstm.weight_ih_l0")
            in_dim = max(1, ih[1] // 32) if ih else input_size
            base_model = DeepLOB(input_size=in_dim, output_size=inferred_out)

        elif algorithm == "Transformer":
            proj = _shape("input_proj.weight")
            in_dim = proj[1] if proj else input_size
            d_model = proj[0] if proj else 64
            if any(k.startswith(prefix + "transformer_encoder.") for k in state.keys()):
                enc_layers = sum(
                    1
                    for k in state.keys()
                    if k.startswith(prefix + "transformer_encoder.layers.") and k.endswith(".linear1.weight")
                ) or 3
                ff_shape = _shape("transformer_encoder.layers.0.linear1.weight")
                dim_ff = ff_shape[0] if ff_shape else 256
                base_model = TimeSeriesTransformer(
                    input_dim=in_dim,
                    d_model=d_model,
                    nhead=4,
                    num_layers=enc_layers,
                    dim_feedforward=dim_ff,
                    output_dim=inferred_out,
                )
            else:
                enc_layers = sum(
                    1
                    for k in state.keys()
                    if k.startswith(prefix + "transformer.layers.") and k.endswith(".linear1.weight")
                ) or 2
                base_model = StandardTransformer(
                    input_size=in_dim,
                    output_size=inferred_out,
                    d_model=d_model,
                    nhead=4,
                    num_layers=enc_layers,
                )

        elif algorithm == "TCN":
            if any(k.startswith(prefix + "network.") for k in state.keys()):
                conv0 = _shape("network.0.conv1.weight")
                in_dim = conv0[1] if conv0 else input_size
                base_model = TCNModel(input_size=in_dim, num_channels=[32, 64, 128], output_size=inferred_out)
            else:
                base_model = TCN(input_size=input_size, output_size=inferred_out)

        elif algorithm == "TabNet":
            bn = _shape("initial_bn.weight")
            in_dim = bn[0] if bn else input_size
            base_model = TabNetEncoder(input_dim=in_dim, output_dim=inferred_out)

        elif algorithm == "Auto-Encoder":
            enc0 = _shape("encoder.0.weight")
            in_dim = enc0[1] if enc0 else input_size
            hidden_dim = max(1, enc0[0] // 2) if enc0 else 32
            base_model = AutoEncoder(input_dim=in_dim, hidden_dim=hidden_dim)

        elif algorithm == "Liquid-NN":
            inp = _shape("input_transform.weight")
            in_dim = inp[1] if inp else input_size
            hidden_dim = inp[0] if inp else 64
            base_model = LiquidNN(input_dim=in_dim, hidden_dim=hidden_dim, output_dim=inferred_out)

        else:
            class MLPFallback(nn.Module):
                def __init__(self, in_sz: int, out_sz: int):
                    super().__init__()
                    self.net = nn.Sequential(
                        nn.Linear(in_sz, 64),
                        nn.ReLU(),
                        nn.Linear(64, 32),
                        nn.ReLU(),
                        nn.Linear(32, out_sz),
                    )

                def forward(self, x):
                    return self.net(x)

            base_model = MLPFallback(input_size, inferred_out)

        if is_dual_head:
            cls_w = state.get("classification_head.weight")
            hidden_dim = int(cls_w.shape[1]) if cls_w is not None else 64
            self.model = DualHeadModel(base_model=base_model, hidden_dim=hidden_dim)
        else:
            self.model = base_model

        try:
            self.model.load_state_dict(state, strict=True)
        except RuntimeError as strict_err:
            print(f"[LivePyTorchModel] Strict load warning for {algorithm}: {strict_err}; falling back to strict=False")
            self.model.load_state_dict(state, strict=False)

        self.model.eval()
        self.model.to(self.device)

    @staticmethod
    def _load_pt_artifact(pt_path: str, algorithm: str) -> Any:
        import torch

        if algorithm in NEXTGEN_ALGORITHMS:
            import dill

            return torch.load(pt_path, map_location="cpu", weights_only=False, pickle_module=dill)

        try:
            return torch.load(pt_path, map_location="cpu", weights_only=True)
        except Exception:
            try:
                import dill

                return torch.load(pt_path, map_location="cpu", weights_only=False, pickle_module=dill)
            except Exception:
                return torch.load(pt_path, map_location="cpu", weights_only=False)

    def predict(self, X):
        import torch

        if isinstance(X, pd.DataFrame):
            X = X.values
        X = np.asarray(X, dtype=np.float32)

        if self.is_nextgen_wrapper:
            if X.ndim == 1:
                X = X.reshape(1, -1)
            raw_pred = self.model.predict(X)
            arr = np.asarray(raw_pred, dtype=np.float64).flatten()
            if self.prediction_target == "advanced_setup" and len(arr) >= 1:
                arr = arr.copy()
                if arr[0] < 0.0 or arr[0] > 1.0:
                    arr[0] = float(1.0 / (1.0 + np.exp(-np.clip(arr[0], -50.0, 50.0))))
            return arr

        if self.algorithm in ("LSTM", "GRU", "TCN", "Transformer", "Liquid-NN"):
            if X.ndim == 2:
                X_t = torch.as_tensor(X, dtype=torch.float32).unsqueeze(0)
            elif X.ndim == 1:
                X_t = torch.as_tensor(X, dtype=torch.float32).unsqueeze(0).unsqueeze(0)
            else:
                X_t = torch.as_tensor(X, dtype=torch.float32)
        elif self.algorithm == "1D-CNN":
            if X.ndim == 2:
                X_t = torch.as_tensor(X[-1:], dtype=torch.float32)
            elif X.ndim == 1:
                X_t = torch.as_tensor(X, dtype=torch.float32).unsqueeze(0)
            else:
                X_t = torch.as_tensor(X, dtype=torch.float32)
        elif self.algorithm == "DeepLOB":
            if X.ndim == 2:
                X_t = torch.as_tensor(X[-1:], dtype=torch.float32)
            elif X.ndim == 1:
                X_t = torch.as_tensor(X, dtype=torch.float32).unsqueeze(0)
            else:
                X_t = torch.as_tensor(X, dtype=torch.float32)
        else:
            if X.ndim == 2:
                X_t = torch.as_tensor(X[-1:], dtype=torch.float32)
            elif X.ndim == 1:
                X_t = torch.as_tensor(X, dtype=torch.float32).unsqueeze(0)
            else:
                X_t = torch.as_tensor(X, dtype=torch.float32)

        X_t = X_t.to(self.device)

        with torch.no_grad():
            if self.algorithm == "Auto-Encoder":
                reconstructed = self.model(X_t)
                raw = torch.mean((reconstructed - X_t) ** 2, dim=1).cpu().numpy().flatten()
                return raw

            out = self.model(X_t)

            if self.prediction_target == "multi_task" and isinstance(out, tuple) and len(out) >= 2:
                class_logits, reg_value = out[0], out[1]
                cls_prob = torch.sigmoid(class_logits).cpu().numpy().flatten()
                reg_val = reg_value.cpu().numpy().flatten()
                return np.concatenate([cls_prob, reg_val])

            if isinstance(out, tuple):
                out = out[0]

            if self.prediction_target == "advanced_setup":
                cls_out = torch.sigmoid(out[:, 0:1])
                if out.ndim > 1 and out.shape[1] > 1:
                    reg_out = out[:, 1:]
                    return torch.cat([cls_out, reg_out], dim=1).cpu().numpy().flatten()
                return cls_out.cpu().numpy().flatten()

            return torch.sigmoid(out).cpu().numpy().flatten()


class _CachedModelBundle:
    """Immutable shared artifact bundle cached by model_id for safe concurrent WS sessions."""

    __slots__ = ("model_id", "version_id", "model", "metadata", "scaler_x", "scaler_y", "pca_data")

    def __init__(
        self,
        model_id: str,
        version_id: str,
        model: Any,
        metadata: Dict[str, Any],
        scaler_x: Any,
        scaler_y: Any,
        pca_data: Optional[Dict[str, Any]],
    ):
        self.model_id = model_id
        self.version_id = version_id
        self.model = model
        self.metadata = metadata
        self.scaler_x = scaler_x
        self.scaler_y = scaler_y
        self.pca_data = pca_data


_BUNDLE_CACHE_LOCK = threading.RLock()
_BUNDLE_CACHE: Dict[str, _CachedModelBundle] = {}


def invalidate_live_inference_cache(model_id: Optional[str] = None) -> None:
    """Evict a single model (or all models if model_id is None) from the live inference artifact cache."""
    with _BUNDLE_CACHE_LOCK:
        if model_id is None:
            _BUNDLE_CACHE.clear()
        else:
            _BUNDLE_CACHE.pop(model_id, None)


def _load_bundle_for_model(model_id: str) -> Optional[_CachedModelBundle]:
    """Load or return cached immutable artifact bundle for model_id."""
    db = SessionLocal()
    try:
        db_model = db.query(models.CustomMLModel).filter(models.CustomMLModel.id == model_id).first()
        if not db_model or not db_model.active_version_id:
            print(f"[InferenceEngine] Model {model_id} not found or no active version.")
            return None

        version = db.query(models.ModelVersion).filter(models.ModelVersion.id == db_model.active_version_id).first()
        if not version:
            print(f"[InferenceEngine] Model version missing for {model_id}.")
            return None

        with _BUNDLE_CACHE_LOCK:
            cached = _BUNDLE_CACHE.get(model_id)
            if cached is not None and cached.version_id == version.id:
                return cached

        model_path = _resolve_artifact_path(version.file_path)
        if model_path and not os.path.exists(model_path):
            alt_pt = os.path.splitext(model_path)[0] + ".pt"
            if os.path.exists(alt_pt):
                model_path = alt_pt

        if not model_path or not os.path.isfile(model_path):
            print(f"[InferenceEngine] Model file missing for {model_id}: {model_path}")
            return None

        # Load metadata (with sibling .json fallback)
        meta: Dict[str, Any] = {}
        meta_candidates = [
            _resolve_artifact_path(version.metadata_path),
            os.path.splitext(model_path)[0] + ".json",
            os.path.join(os.path.dirname(model_path), "metadata.json"),
        ]
        for mp in meta_candidates:
            if mp and os.path.isfile(mp):
                try:
                    with open(mp, "r", encoding="utf-8") as f:
                        loaded_meta = json.load(f)
                    if isinstance(loaded_meta, dict):
                        meta = loaded_meta
                        break
                except Exception as e:
                    print(f"[InferenceEngine] Failed to read metadata from {mp}: {e}")

        # Load auxiliary scaler, scaler_y, and PCA artifacts
        scaler_x = None
        scaler_x_path = _find_companion_file(model_path, "scaler", meta)
        if scaler_x_path:
            try:
                loaded_sx = joblib.load(scaler_x_path)
                if not (isinstance(loaded_sx, str) and loaded_sx == "none"):
                    scaler_x = loaded_sx
            except Exception as e:
                print(f"[InferenceEngine] Failed to load scaler {scaler_x_path}: {e}")

        scaler_y = None
        scaler_y_path = _find_companion_file(model_path, "scaler_y", meta)
        if scaler_y_path:
            try:
                scaler_y = joblib.load(scaler_y_path)
            except Exception as e:
                print(f"[InferenceEngine] Failed to load scaler_y {scaler_y_path}: {e}")

        pca_data = None
        pca_path = _find_companion_file(model_path, "pca", meta)
        if pca_path:
            try:
                loaded_pca = joblib.load(pca_path)
                if isinstance(loaded_pca, dict) and "pca" in loaded_pca and "to_compress" in loaded_pca:
                    pca_data = loaded_pca
            except Exception as e:
                print(f"[InferenceEngine] Failed to load PCA {pca_path}: {e}")

        algorithm = (meta.get("algorithm") or db_model.model_type or "").strip()
        lower_path = model_path.lower()
        print(f"[InferenceEngine] Loading model {model_id} ({algorithm}) from {model_path}")

        try:
            if algorithm in RL_ALGORITHMS or lower_path.endswith(".zip"):
                from stable_baselines3 import A2C, DDPG, DQN, PPO, SAC, TD3

                algo_map = {
                    "PPO-RL": PPO,
                    "SAC-RL": SAC,
                    "A2C-RL": A2C,
                    "DDPG-RL": DDPG,
                    "DQN-RL": DQN,
                    "TD3-RL": TD3,
                }
                ModelClass = algo_map.get(algorithm)
                if not ModelClass:
                    print(f"[InferenceEngine] Unsupported RL algorithm: {algorithm}")
                    return None
                loaded_model = ModelClass.load(model_path)
            elif algorithm in PYTORCH_ALGORITHMS or algorithm in NEXTGEN_ALGORITHMS or lower_path.endswith((".pt", ".pth")):
                features = meta.get("features") or []
                prediction_target = meta.get("prediction_target", "classification")
                input_size = len(features) if features else 1
                out_size = 3 if prediction_target == "advanced_setup" else 1
                loaded_model = LivePyTorchModel(
                    pt_path=model_path,
                    algorithm=algorithm,
                    input_size=input_size,
                    out_size=out_size,
                    prediction_target=prediction_target,
                )
            else:
                loaded_model = joblib.load(model_path)
        except Exception as e:
            print(f"[InferenceEngine] Failed to load model file {model_path}: {e}")
            return None

        bundle = _CachedModelBundle(
            model_id=model_id,
            version_id=version.id,
            model=loaded_model,
            metadata=meta,
            scaler_x=scaler_x,
            scaler_y=scaler_y,
            pca_data=pca_data,
        )
        with _BUNDLE_CACHE_LOCK:
            _BUNDLE_CACHE[model_id] = bundle
        return bundle
    finally:
        db.close()


class LiveInferenceEngine:
    """Per-connection live inference session backed by a read-only shared artifact cache."""

    def __init__(self, throttle_ms: float = 1000.0):
        self.active_model_id: Optional[str] = None
        self.model: Any = None
        self.extractor: Optional[LiveFeatureExtractor] = None
        self.metadata: Optional[Dict[str, Any]] = None
        self.scaler_y: Any = None
        self.is_running: bool = False
        self._last_prediction_time: float = 0.0
        self.throttle_ms: float = float(throttle_ms)

    def load_model(self, model_id: str) -> bool:
        bundle = _load_bundle_for_model(model_id)
        if bundle is None:
            return False

        self.active_model_id = bundle.model_id
        self.model = bundle.model
        self.metadata = dict(bundle.metadata)
        self.scaler_y = bundle.scaler_y
        self.extractor = LiveFeatureExtractor(
            metadata=bundle.metadata,
            scaler=bundle.scaler_x,
            pca_data=bundle.pca_data,
        )
        return True

    def process_market_data(self, market_data: Dict[str, Any]) -> Optional[Dict[str, float]]:
        """
        Called when new market data (tick/candle) arrives.
        Returns predicted TP/SL if inference runs.
        """
        if not self.model or not self.extractor or self.metadata is None:
            return None

        current_time = time.monotonic() * 1000.0
        if current_time - self._last_prediction_time < self.throttle_ms:
            return None

        self._last_prediction_time = current_time

        # 1. Feature Extraction (with PCA + Scaler)
        features_df = self.extractor.process_tick(market_data)
        if features_df is None:
            return None

        # 2. Prediction
        try:
            algorithm = (self.metadata.get("algorithm") or "").strip()

            if algorithm in RL_ALGORITHMS:
                obs = features_df.values
                action, _ = self.model.predict(obs, deterministic=True)
                preds = action

                if self.metadata.get("prediction_target") == "advanced_setup" and isinstance(action, (list, np.ndarray)):
                    action_arr = np.asarray(action)
                    if action_arr.ndim > 1:
                        action_arr = action_arr[0]

                    current_price = float(
                        market_data.get(
                            "currentPrice",
                            market_data.get("price", market_data.get("Close", market_data.get("midPrice", 0.0))),
                        )
                    )

                    if len(action_arr) >= 3 and current_price > 0:
                        sl_dist = max(0.001, (float(action_arr[1]) + 1.0) / 2.0 * 0.1 * current_price)
                        tp_dist = max(0.001, (float(action_arr[2]) + 1.0) / 2.0 * 0.1 * current_price)
                        action_val = float(action_arr[0])
                    elif len(action_arr) == 1 and current_price > 0:
                        sl_dist = 0.005 * current_price
                        tp_dist = 0.005 * current_price
                        action_val = float(action_arr[0])
                    else:
                        return {}

                    if action_val > 0.33:
                        target_tp = current_price + tp_dist
                        target_sl = current_price - sl_dist
                    elif action_val < -0.33:
                        target_tp = current_price - tp_dist
                        target_sl = current_price + sl_dist
                    else:
                        target_tp = current_price + tp_dist
                        target_sl = current_price - sl_dist

                    return {
                        "Target_TP": float(target_tp),
                        "Target_SL": float(target_sl),
                    }
            else:
                preds = self.model.predict(features_df)

            result: Dict[str, float] = {}

            if isinstance(preds, (list, np.ndarray)):
                preds_arr = np.asarray(preds, dtype=np.float64).copy()
                if preds_arr.ndim > 1:
                    preds_arr = preds_arr[0]

                target_cols = self.metadata.get("target_column", [])
                prediction_target = self.metadata.get("prediction_target", "")

                if prediction_target == "advanced_setup" and len(preds_arr) >= 3:
                    if self.scaler_y is not None:
                        try:
                            unscaled = self.scaler_y.inverse_transform([preds_arr[1:3]])[0]
                            preds_arr[1] = unscaled[0]
                            preds_arr[2] = unscaled[1]
                        except Exception as e:
                            print(f"[InferenceEngine] Scaler inverse transform failed: {e}")

                    direction = float(preds_arr[0])
                    sl_dist = abs(float(preds_arr[1]))
                    tp_dist = abs(float(preds_arr[2]))

                    current_price = float(
                        market_data.get(
                            "currentPrice",
                            market_data.get("price", market_data.get("Close", market_data.get("midPrice", 0.0))),
                        )
                    )

                    if current_price > 0:
                        if direction >= 0.5:
                            target_sl = current_price * (1.0 - sl_dist)
                            target_tp = current_price * (1.0 + tp_dist)
                        else:
                            target_sl = current_price * (1.0 + sl_dist)
                            target_tp = current_price * (1.0 - tp_dist)

                        return {
                            "Target_TP": float(target_tp),
                            "Target_SL": float(target_sl),
                        }

                if isinstance(target_cols, list) and len(target_cols) > 0:
                    for i, col in enumerate(target_cols):
                        if i < len(preds_arr):
                            result[col] = float(preds_arr[i])
                elif len(preds_arr) >= 2:
                    if len(preds_arr) == 2:
                        result["Target_TP"] = float(preds_arr[0])
                        result["Target_SL"] = float(preds_arr[1])
                    else:
                        result["Target_TP"] = float(preds_arr[1])
                        result["Target_SL"] = float(preds_arr[2])

            return result
        except Exception as e:
            import traceback

            traceback.print_exc()
            print(f"[InferenceEngine] Prediction error: {e}")
            return None


# Backward-compatible export (WebSocket routes must instantiate LiveInferenceEngine() per connection)
inference_engine = LiveInferenceEngine()
