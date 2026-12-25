import logging
from typing import Dict, Any
import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader, TensorDataset

logger = logging.getLogger(__name__)

class MambaSSMModel:
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.model = None
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.proj_in = None
        self.mamba_block = None
        self.proj_out = None
        self.use_mamba = False
        
    def _build_model(self, input_dim: int, output_dim: int):
        try:
            from mamba_ssm import Mamba
            d_model = self.config.get("mamba_d_model", 64)
            d_state = self.config.get("mamba_d_state", 16)
            d_conv = self.config.get("mamba_d_conv", 4)
            expand = self.config.get("mamba_expand", 2)
            
            self.proj_in = nn.Linear(input_dim, d_model).to(self.device)
            self.mamba_block = Mamba(
                d_model=d_model,
                d_state=d_state,
                d_conv=d_conv,
                expand=expand
            ).to(self.device)
            self.proj_out = nn.Linear(d_model, output_dim).to(self.device)
            self.use_mamba = True
        except ImportError:
            logger.warning("mamba_ssm not installed. Falling back to GRU sequence backbone.")
            self.proj_in = None
            self.mamba_block = nn.GRU(input_dim, 64, batch_first=True).to(self.device)
            self.proj_out = nn.Linear(64, output_dim).to(self.device)
            self.use_mamba = False

    def _forward_tensor(self, X_t: torch.Tensor) -> torch.Tensor:
        if X_t.dim() == 2:
            X_t = X_t.unsqueeze(1)
        if self.use_mamba:
            x = self.proj_in(X_t)
            out = self.mamba_block(x)
            return self.proj_out(out[:, -1, :])
        out, _ = self.mamba_block(X_t)
        return self.proj_out(out[:, -1, :])

    def train(self, X_train: np.ndarray, y_train: np.ndarray, epochs: int = 10):
        logger.info(f"Training Mamba SSM with {epochs} epochs on shape {X_train.shape}")
        
        input_dim = X_train.shape[1] if len(X_train.shape) == 2 else X_train.shape[-1]
        output_dim = y_train.shape[1] if len(y_train.shape) > 1 else 1
        
        self._build_model(input_dim, output_dim)
        
        X_t = torch.FloatTensor(X_train)
        y_t = torch.FloatTensor(y_train)
        if len(y_t.shape) == 1:
            y_t = y_t.unsqueeze(1)

        batch_size = min(int(self.config.get("batch_size", 64)), max(1, len(X_t)))
        loader = DataLoader(TensorDataset(X_t, y_t), batch_size=batch_size, shuffle=True)

        is_clf = self.config.get("prediction_target") == "classification" and output_dim == 1
        criterion = nn.BCEWithLogitsLoss() if is_clf else nn.MSELoss()
        
        params = list(self.mamba_block.parameters()) + list(self.proj_out.parameters())
        if self.use_mamba and self.proj_in is not None:
            params = list(self.proj_in.parameters()) + params
            
        optimizer = torch.optim.Adam(params, lr=float(self.config.get("learning_rate", 0.001)))
        
        last_loss = 0.0
        for epoch in range(epochs):
            self.mamba_block.train()
            self.proj_out.train()
            if self.proj_in is not None:
                self.proj_in.train()
            epoch_loss = 0.0
            for bx, by in loader:
                bx, by = bx.to(self.device), by.to(self.device)
                optimizer.zero_grad()
                out = self._forward_tensor(bx)
                loss = criterion(out, by)
                loss.backward()
                torch.nn.utils.clip_grad_norm_(params, max_norm=1.0)
                optimizer.step()
                epoch_loss += float(loss.item())
            last_loss = epoch_loss / max(1, len(loader))
            if epoch % max(1, epochs // 5) == 0:
                logger.info(f"Epoch {epoch}: Loss = {last_loss:.4f}")
                
        return {"loss": last_loss, "status": "completed"}

    def predict(self, X: np.ndarray) -> np.ndarray:
        if self.mamba_block is None or self.proj_out is None:
            raise ValueError("MambaSSMModel is not trained yet.")
        device = getattr(self, "device", torch.device("cpu"))
        self.mamba_block.to(device).eval()
        self.proj_out.to(device).eval()
        if self.proj_in is not None:
            self.proj_in.to(device).eval()

        X_t = torch.FloatTensor(X)
        preds = []
        with torch.no_grad():
            for i in range(0, len(X_t), 256):
                bx = X_t[i:i + 256].to(device)
                preds.append(self._forward_tensor(bx).cpu().numpy())
        return np.concatenate(preds, axis=0) if preds else np.empty((0, 1))
