import logging
from typing import Dict, Any
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim

logger = logging.getLogger(__name__)

class GNNRLCore(nn.Module):
    def __init__(self, input_dim, hidden_dim, output_dim):
        super().__init__()
        # We'll use a standard nn.Linear to simulate node embedding if torch_geometric is not fully configured
        # In a real environment with torch_geometric:
        # from torch_geometric.nn import GCNConv
        # self.conv1 = GCNConv(input_dim, hidden_dim)
        
        # Fallback to a dense simulation of a graph fully connected
        self.node_embedder = nn.Linear(input_dim, hidden_dim)
        self.graph_attention = nn.MultiheadAttention(embed_dim=hidden_dim, num_heads=2, batch_first=True)
        self.rl_actor = nn.Linear(hidden_dim, output_dim)
        
    def forward(self, x):
        # x shape: (batch, nodes, features)
        if len(x.shape) == 2:
            # treat features as multiple nodes of size 1 if needed, or unsqueeze
            x = x.unsqueeze(1)
            
        embedded = self.node_embedder(x)
        # Self-attention to simulate message passing between fully connected nodes
        attn_out, _ = self.graph_attention(embedded, embedded, embedded)
        # Aggregate graph state
        graph_state = torch.mean(attn_out, dim=1)
        action_logits = self.rl_actor(graph_state)
        return action_logits

class GNNRLModel:
    """
    Graph Neural Network Reinforcement Learning (GNN-RL)
    Models the entire market (coins, correlations, liquidity) as a Graph
    and applies RL to navigate and trade across the graph structure.
    """
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.num_nodes = config.get("num_nodes", 50)
        self.hidden_dim = config.get("hidden_dim", 64)
        self.model = None
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        logger.info(f"Initialized GNNRLModel for {self.num_nodes} interconnected assets on {self.device}")

    def train(self, X_train: np.ndarray, y_train: np.ndarray, epochs: int = 10):
        logger.info(f"Training GNN-RL agent on graph structure shape {X_train.shape}")
        
        input_dim = X_train.shape[1] if len(X_train.shape) == 2 else X_train.shape[-1]
        output_dim = y_train.shape[1] if len(y_train.shape) > 1 else 1
        
        self.model = GNNRLCore(input_dim, self.hidden_dim, output_dim).to(self.device)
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
            
        logger.info(f"GNN-RL training completed. Final Loss: {last_loss:.4f}")
        return {"status": "success", "loss": float(last_loss)}

    def predict(self, X: np.ndarray) -> np.ndarray:
        if self.model is None:
            raise ValueError("GNN-RL model is not trained yet.")
        self.model.to(self.device).eval()
        X_tensor = torch.FloatTensor(X)
        preds = []
        with torch.no_grad():
            for i in range(0, len(X_tensor), 256):
                preds.append(self.model(X_tensor[i:i + 256].to(self.device)).cpu().numpy())
        return np.concatenate(preds, axis=0) if preds else np.empty((0, 1))
