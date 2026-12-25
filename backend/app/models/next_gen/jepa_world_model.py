import logging
from typing import Dict, Any
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim

logger = logging.getLogger(__name__)

class JEPAEncoder(nn.Module):
    def __init__(self, input_dim, embed_dim):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(input_dim, 256),
            nn.LayerNorm(256),
            nn.GELU(),
            nn.Linear(256, embed_dim)
        )
    def forward(self, x):
        return self.net(x)

class JEPAPredictor(nn.Module):
    def __init__(self, embed_dim):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(embed_dim, 256),
            nn.GELU(),
            nn.Linear(256, embed_dim)
        )
    def forward(self, x):
        return self.net(x)

class JEPACore(nn.Module):
    def __init__(self, input_dim, embed_dim, output_dim):
        super().__init__()
        self.encoder = JEPAEncoder(input_dim, embed_dim)
        self.predictor = JEPAPredictor(embed_dim)
        self.head = nn.Linear(embed_dim, output_dim)
    
    def forward(self, x):
        z = self.encoder(x)
        # JEPA predicts future latent states. For basic implementation, we just pass through predictor.
        z_pred = self.predictor(z) 
        out = self.head(z_pred)
        return out

class JEPAWorldModel:
    """
    Joint Embedding Predictive Architecture (JEPA)
    Learns high-level representations by predicting missing parts of the market state
    in latent space, avoiding pixel-level/raw-level generative overhead.
    """
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.embed_dim = config.get("embed_dim", 128)
        self.model = None
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        logger.info(f"Initialized JEPAWorldModel (embed_dim={self.embed_dim}) on {self.device}")

    def train(self, X_train: np.ndarray, y_train: np.ndarray, epochs: int = 10):
        logger.info(f"Training JEPA World Model on shape {X_train.shape}")
        
        input_dim = X_train.shape[1]
        output_dim = y_train.shape[1] if len(y_train.shape) > 1 else 1
        
        self.model = JEPACore(input_dim, self.embed_dim, output_dim).to(self.device)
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
            
        logger.info(f"JEPA training completed. Final Loss: {last_loss:.4f}")
        return {"status": "success", "loss": float(last_loss)}

    def predict(self, X: np.ndarray) -> np.ndarray:
        if self.model is None:
            raise ValueError("JEPA model is not trained yet.")
        self.model.to(self.device).eval()
        X_tensor = torch.FloatTensor(X)
        preds = []
        with torch.no_grad():
            for i in range(0, len(X_tensor), 256):
                preds.append(self.model(X_tensor[i:i + 256].to(self.device)).cpu().numpy())
        return np.concatenate(preds, axis=0) if preds else np.empty((0, 1))

