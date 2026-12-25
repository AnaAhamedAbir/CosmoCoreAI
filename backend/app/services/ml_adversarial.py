import torch
import torch.nn as nn

def generate_fgsm_attack(model, loss_fn, inputs, targets, epsilon=0.01):
    """
    Generates adversarial examples using Fast Gradient Sign Method (FGSM).
    Clones inputs so the caller's original tensor is never mutated in-place.
    """
    adv_inputs = inputs.detach().clone().requires_grad_(True)
    outputs = model(adv_inputs)
    
    # Handle both binary classification (N, 1) and cross-entropy (N, C)
    if outputs.shape == targets.shape:
        loss = loss_fn(outputs, targets)
    else:
        # e.g., if outputs is squeezed but targets is not
        loss = loss_fn(outputs.squeeze(-1), targets.view(-1))
        
    model.zero_grad()
    loss.backward()
    
    data_grad = adv_inputs.grad.data
    perturbed_data = adv_inputs + epsilon * data_grad.sign()
    
    # Detach to avoid interfering with next backward pass
    return perturbed_data.detach()
