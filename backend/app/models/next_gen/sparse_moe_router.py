import logging
from typing import Dict, Any
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from .jepa_world_model import JEPACore
from .time_llm import TimeLLMCore
from .ttft import TTFTCore
from .gnn_rl import GNNRLCore
from .snn_liquid import SNNLiquidCore
from ..classic_dl_models import SimpleLSTM, SimpleGRU, CNN1D, DeepLOB, TCN, StandardTransformer

logger = logging.getLogger(__name__)

class GenericPyTorchWrapper(nn.Module):
    def __init__(self, core_module):
        super().__init__()
        self.core = core_module
    def forward(self, x):
        return self.core(x)

class SparseMoERouterModel:
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        # 5 Next-Gen Experts + 6 Classic PyTorch Experts + 2 Dense MLPs = 13 Experts Total
        self.num_experts = 13
        self.top_k = config.get("top_k", 2)
        self.gate = None
        self.experts = nn.ModuleList()
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    def _forward_batch(self, bx: torch.Tensor):
        """Vectorized per-expert sparse dispatch (avoids O(N*K) per-sample Python autograd blowup)."""
        x_gate = bx.mean(dim=1) if bx.dim() == 3 else bx
        gate_logits = self.gate(x_gate)
        topk_values, topk_indices = torch.topk(gate_logits, self.top_k, dim=-1)
        routing_weights = F.softmax(topk_values, dim=-1)

        out_dim = self.output_dim
        final_out = torch.zeros((bx.size(0), out_dim), device=bx.device, dtype=bx.dtype)

        # Group batch indices by expert_idx so each active expert runs a single batched forward pass
        for expert_idx in range(self.num_experts):
            mask = (topk_indices == expert_idx)  # (B, top_k)
            if not mask.any():
                continue
            sample_indices, slot_indices = torch.where(mask)
            unique_samples, inv = torch.unique(sample_indices, return_inverse=True)
            x_sub = bx[unique_samples]
            expert_out = self.experts[expert_idx](x_sub)
            if expert_out.dim() == 3:
                expert_out = expert_out[:, -1, :]
            if expert_out.dim() == 1:
                expert_out = expert_out.unsqueeze(-1)
            weights = routing_weights[sample_indices, slot_indices].unsqueeze(-1)
            final_out.index_add_(0, sample_indices, weights * expert_out[inv])

        return final_out, gate_logits

    def train(self, X_train: np.ndarray, y_train: np.ndarray, epochs: int = 10):
        logger.info(f"Training Sparse MoE Router with {epochs} epochs on {X_train.shape} across {self.num_experts} Mixed Experts")
        
        input_dim = X_train.shape[1] if len(X_train.shape) == 2 else X_train.shape[-1]
        output_dim = y_train.shape[1] if len(y_train.shape) > 1 else 1
        self.output_dim = output_dim
        
        # Initialize Gate
        self.gate = nn.Linear(input_dim, self.num_experts).to(self.device)
        
        # Initialize Real Next-Gen + Classic Experts
        self.experts = nn.ModuleList([
            # Next-Gen
            GenericPyTorchWrapper(JEPACore(input_dim, 128, output_dim)),
            GenericPyTorchWrapper(TimeLLMCore(input_dim, 64, output_dim)),
            GenericPyTorchWrapper(TTFTCore(input_dim, 64, output_dim)),
            GenericPyTorchWrapper(GNNRLCore(input_dim, 64, output_dim)),
            GenericPyTorchWrapper(SNNLiquidCore(input_dim, 128, output_dim)),
            # Classic
            GenericPyTorchWrapper(SimpleLSTM(input_size=input_dim, hidden_size=64, num_layers=2, output_size=output_dim)),
            GenericPyTorchWrapper(SimpleGRU(input_size=input_dim, hidden_size=64, num_layers=2, output_size=output_dim)),
            GenericPyTorchWrapper(CNN1D(input_size=input_dim, output_size=output_dim)),
            GenericPyTorchWrapper(DeepLOB(input_size=input_dim, output_size=output_dim)),
            GenericPyTorchWrapper(TCN(input_size=input_dim, output_size=output_dim)),
            GenericPyTorchWrapper(StandardTransformer(input_size=input_dim, output_size=output_dim, d_model=64, nhead=4, num_layers=2)),
            # Standard MLP for diversity
            nn.Sequential(nn.Linear(input_dim, 128), nn.GELU(), nn.Linear(128, output_dim)),
            nn.Sequential(nn.Linear(input_dim, 64), nn.ReLU(), nn.Linear(64, output_dim))
        ]).to(self.device)
            
        X_t = torch.FloatTensor(X_train)
        y_t = torch.FloatTensor(y_train)
        if len(y_t.shape) == 1:
            y_t = y_t.unsqueeze(1)

        from torch.utils.data import DataLoader, TensorDataset
        batch_size = min(int(self.config.get("batch_size", 64)), max(1, len(X_t)))
        loader = DataLoader(TensorDataset(X_t, y_t), batch_size=batch_size, shuffle=True)
            
        is_clf = self.config.get("prediction_target") == "classification" and output_dim == 1
        criterion = nn.BCEWithLogitsLoss() if is_clf else nn.MSELoss()
        params = list(self.gate.parameters())
        for e in self.experts:
            params.extend(list(e.parameters()))
            
        optimizer = torch.optim.AdamW(params, lr=float(self.config.get("learning_rate", 0.001)))
        
        last_main_loss = 0.0
        for epoch in range(epochs):
            self.gate.train()
            self.experts.train()
            epoch_total = 0.0
            epoch_main = 0.0
            for bx, by in loader:
                bx, by = bx.to(self.device), by.to(self.device)
                optimizer.zero_grad()
                final_out, gate_logits = self._forward_batch(bx)
                loss = criterion(final_out, by)
                
                # Add auxiliary load balancing loss
                importance = gate_logits.softmax(dim=-1).sum(dim=0)
                load_loss = importance.var() * 0.01
                total_loss = loss + load_loss
                
                total_loss.backward()
                torch.nn.utils.clip_grad_norm_(params, max_norm=1.0)
                optimizer.step()
                epoch_total += float(total_loss.item())
                epoch_main += float(loss.item())

            last_main_loss = epoch_main / max(1, len(loader))
            if epoch % max(1, epochs // 5) == 0:
                logger.info(f"Epoch {epoch}: Total Loss = {epoch_total / max(1, len(loader)):.4f}, Main Loss = {last_main_loss:.4f}")
                
        return {"loss": last_main_loss, "status": "completed"}

    def predict(self, X: np.ndarray) -> np.ndarray:
        if self.gate is None:
            return np.zeros((X.shape[0], 1))
        if not hasattr(self, "output_dim"):
            self.output_dim = 1

        self.gate.to(self.device).eval()
        self.experts.to(self.device).eval()
        X_t = torch.FloatTensor(X)
        preds = []
        with torch.no_grad():
            for i in range(0, len(X_t), 256):
                bx = X_t[i:i + 256].to(self.device)
                out_b, _ = self._forward_batch(bx)
                preds.append(out_b.cpu().numpy())
                
        return np.concatenate(preds, axis=0) if preds else np.empty((0, self.output_dim))
