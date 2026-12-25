import logging
from typing import Dict, Any
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim

logger = logging.getLogger(__name__)

class TTFTCore(nn.Module):
    def __init__(self, input_dim, d_token, output_dim):
        super().__init__()
        # Tokenize tabular features
        self.feature_tokenizer = nn.Linear(input_dim, d_token)
        
        # Temporal dependencies via Transformer
        encoder_layer = nn.TransformerEncoderLayer(d_model=d_token, nhead=4, batch_first=True)
        self.transformer = nn.TransformerEncoder(encoder_layer, num_layers=3)
        
        self.head = nn.Sequential(
            nn.Linear(d_token, d_token // 2),
            nn.GELU(),
            nn.Linear(d_token // 2, output_dim)
        )
        
    def forward(self, x):
        # x shape: (batch, seq_len, input_dim)
        if len(x.shape) == 2:
            x = x.unsqueeze(1)
            
        tokens = self.feature_tokenizer(x)
        encoded = self.transformer(tokens)
        
        # Aggregate temporal sequence
        pooled = torch.mean(encoded, dim=1)
        return self.head(pooled)

class TTFTModel:
    """
    Temporal Tabular Foundation Models (TTFT)
    Designed to handle heterogeneous tabular data with temporal dependencies,
    making it perfect for combined orderbook, on-chain, and macro data.
    """
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.d_token = config.get("d_token", 64)
        self.model = None
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        logger.info(f"Initialized TTFTModel (d_token={self.d_token}) on {self.device}")

    def train(self, X_train: np.ndarray, y_train: np.ndarray, epochs: int = 10):
        logger.info(f"Training TTFT on tabular sequence {X_train.shape}")
        
        input_dim = X_train.shape[1] if len(X_train.shape) == 2 else X_train.shape[-1]
        output_dim = y_train.shape[1] if len(y_train.shape) > 1 else 1
        
        self.model = TTFTCore(input_dim, self.d_token, output_dim).to(self.device)
        optimizer = optim.AdamW(self.model.parameters(), lr=float(self.config.get("learning_rate", 0.001)))
        is_clf = self.config.get("prediction_target") == "classification" and output_dim == 1
        criterion = nn.BCEWithLogitsLoss() if is_clf else nn.MSELoss()
        
        X_tensor = torch.FloatTensor(X_train)
        y_tensor = torch.FloatTensor(y_train)
        if len(y_tensor.shape) == 1:
            y_tensor = y_tensor.unsqueeze(1)

        from torch.utils.data import DataLoader, TensorDataset
        loader = DataLoader(TensorDataset(X_tensor, y_tensor), batch_size=min(int(self.config.get("batch_size", 64)), max(1, len(X_tensor))), shuffle=True)
            
        self.model.train()
        last_loss = 0.0
        for epoch in range(epochs):
            epoch_loss = 0.0
            for bx, by in loader:
                bx, by = bx.to(self.device), by.to(self.device)
                optimizer.zero_grad()
                outputs = self.model(bx)
                loss = criterion(outputs, by)
                loss.backward()
                optimizer.step()
                epoch_loss += float(loss.item())
            last_loss = epoch_loss / max(1, len(loader))
            
        logger.info(f"TTFT training completed. Final Loss: {last_loss:.4f}")
        return {"status": "success", "loss": float(last_loss)}

    def predict(self, X: np.ndarray) -> np.ndarray:
        if self.model is None:
            raise ValueError("TTFT model is not trained yet.")
        self.model.to(self.device).eval()
        X_tensor = torch.FloatTensor(X)
        preds = []
        with torch.no_grad():
            for i in range(0, len(X_tensor), 256):
                preds.append(self.model(X_tensor[i:i + 256].to(self.device)).cpu().numpy())
        return np.concatenate(preds, axis=0) if preds else np.empty((0, 1))
