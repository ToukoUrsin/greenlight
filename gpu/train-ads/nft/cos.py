#!/usr/bin/env python
"""Cosine between the weight updates dW = B @ A of two LoRAs (all modules together, and the per-module median), without forming dW:
<B1A1, B2A2> = tr((B1^T B2)(A2 A1^T)).   python cos.py A.safetensors B.safetensors"""
import sys, json, torch
from safetensors.torch import load_file
a, b = load_file(sys.argv[1]), load_file(sys.argv[2])
dot = na = nb = 0.0; per = []
for k in a:
    if not k.endswith('lora_A.weight'): continue
    kb = k.replace('lora_A', 'lora_B')
    A1, B1, A2, B2 = (t.double() for t in (a[k], a[kb], b[k], b[kb]))
    d = torch.trace((B1.T @ B2) @ (A2 @ A1.T)).item()
    n1 = torch.trace((B1.T @ B1) @ (A1 @ A1.T)).item(); n2 = torch.trace((B2.T @ B2) @ (A2 @ A2.T)).item()
    dot += d; na += n1; nb += n2; per.append(d / max(1e-30, (n1 * n2) ** 0.5))
per.sort()
print(json.dumps({'cosine_all': dot / (na * nb) ** 0.5, 'cosine_module_median': per[len(per) // 2], 'norm_a': na ** 0.5, 'norm_b': nb ** 0.5, 'modules': len(per)}))
