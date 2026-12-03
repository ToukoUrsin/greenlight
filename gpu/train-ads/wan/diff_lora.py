#!/usr/bin/env python3
"""Difference LoRA: A - k * B for two musubi Wan LoRAs (lora_unet_* keys), exact, by concatenating ranks.
delta_W = up_A @ down_A * (alpha_A / r_A) - k * up_B @ down_B * (alpha_B / r_B)
        = [up_A * sA, -k * up_B * sB] @ [down_A; down_B]       -> rank r_A + r_B, alpha = rank (scale 1).
usage: diff_lora.py A.safetensors B.safetensors K OUT.safetensors"""
import sys, torch
from safetensors.torch import load_file, save_file
a, b, k, out = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
A, B = load_file(a), load_file(b)
mods = sorted({key.rsplit('.lora_down.weight', 1)[0] for key in A if key.endswith('.lora_down.weight')})
o = {}
for m in mods:
    dA, uA, dB, uB = A[m + '.lora_down.weight'].float(), A[m + '.lora_up.weight'].float(), B[m + '.lora_down.weight'].float(), B[m + '.lora_up.weight'].float()
    sA = float(A[m + '.alpha']) / dA.shape[0] if m + '.alpha' in A else 1.0
    sB = float(B[m + '.alpha']) / dB.shape[0] if m + '.alpha' in B else 1.0
    dt = A[m + '.lora_down.weight'].dtype
    o[m + '.lora_down.weight'] = torch.cat([dA, dB], 0).to(dt).contiguous()
    o[m + '.lora_up.weight'] = torch.cat([uA * sA, -k * uB * sB], 1).to(dt).contiguous()
    o[m + '.alpha'] = torch.tensor(float(dA.shape[0] + dB.shape[0]))
# check one module exactly
m = mods[0]
ref = A[m + '.lora_up.weight'].float() @ A[m + '.lora_down.weight'].float() * (float(A[m + '.alpha']) / A[m + '.lora_down.weight'].shape[0]) - k * B[m + '.lora_up.weight'].float() @ B[m + '.lora_down.weight'].float() * (float(B[m + '.alpha']) / B[m + '.lora_down.weight'].shape[0])
got = o[m + '.lora_up.weight'].float() @ o[m + '.lora_down.weight'].float()
print('modules', len(mods), 'max abs err', (ref - got).abs().max().item(), 'ref scale', ref.abs().max().item())
save_file(o, out, metadata={'ss_network_module': 'networks.lora_wan', 'note': f'{a} - {k} x {b}, ranks concatenated'})
print('wrote', out)
