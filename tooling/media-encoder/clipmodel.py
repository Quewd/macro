"""Shared constants and helpers for the media index (CLIP ViT-B/32, 512-d)."""
import math

MODEL_ID = "openai/clip-vit-base-patch32"  # OpenAI CLIP, MIT licence
DIM = 512


def l2norm(vec):
    n = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / n for x in vec]


def pick_device():
    import torch
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"
