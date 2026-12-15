"""Build step: download the text half of CLIP ViT-B/32 once and save it, with the tokenizer, to a folder.
The running image loads from that folder (MODEL_DIR), so a start needs no network."""
import sys

from transformers import CLIPTextModelWithProjection, CLIPTokenizer

from clipmodel import MODEL_ID

out = sys.argv[1]
CLIPTokenizer.from_pretrained(MODEL_ID).save_pretrained(out)
CLIPTextModelWithProjection.from_pretrained(MODEL_ID).save_pretrained(out)
