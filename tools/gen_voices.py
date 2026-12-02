#!/usr/bin/env python3
"""Synthesize every voiced line with Piper (libritts_r multi-speaker model) and encode to MP3.

Usage: gen_voices.py <lines.json> <model.onnx> <out dir>
lines.json is dumped from the running game (window.HILL.allLines() and each cast member's voice settings).
Each character gets a speaker, a pace and a pitch shift; ffmpeg adds a little low-end and compression.
"""
import sys, json, wave, os, subprocess, tempfile, re
from piper import PiperVoice, SynthesisConfig

lines_file, model, out = sys.argv[1:4]
data = json.load(open(lines_file)); os.makedirs(out, exist_ok=True)
voice = PiperVoice.load(model); sr = voice.config.sample_rate
SAY = [("Madonn'", 'Madone'), ("'em", 'em'), ("'cause", 'cuz'), ('paisan', 'pie zahn'), ('SAL!', 'Sal!!'), ('Vincenzo', 'Vin chen zo'), ('Caruso', 'Ka roo so'), ('Bellanca', 'Bell onka'), ('Moretti', 'Mo retty'),
       ('cannoli', 'ca no lee'), ('Bavaro', 'Bah varo'), ('Ingol', 'Ing gol'), ('Regale', 'Ray gah lay'), ('La Grotta', 'La Grotta'), ('nonna', 'no na'), ('guinea', 'ginny'), ('...', ', '), ('Potosi', 'Po toe see')]
done = 0
for l in data['lines']:
    dst = os.path.join(out, l['id'] + '.mp3')
    if os.path.exists(dst) and '--force' not in sys.argv: continue
    spk, pace, pitch = data['cast'][l['who']]
    text = l['text']
    for a, b in SAY: text = text.replace(a, b)
    text = re.sub(r'\s+', ' ', text)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp: path = tmp.name
    with wave.open(path, 'wb') as w:
        voice.synthesize_wav(text, w, syn_config=SynthesisConfig(speaker_id=spk, length_scale=pace, noise_scale=0.72, noise_w_scale=0.9))
    af = f"asetrate={int(sr * pitch)},aresample={sr},atempo={1 / pitch:.4f},bass=g=3:f=140,acompressor=threshold=0.2:ratio=3:makeup=2,loudnorm=I=-17:TP=-1.5,apad=pad_dur=0.12"
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', path, '-af', af, '-ac', '1', '-ar', '22050', '-b:a', '48k', dst], check=True)
    os.unlink(path); done += 1
print('synthesized', done, 'of', len(data['lines']))
