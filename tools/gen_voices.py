#!/usr/bin/env python3
"""Generate mob-accented voice-over with Kokoro-82M (Apache-2.0).

usage: python gen_voices.py <lines.json> <out dir> [--only who,who] [--ids id,id] [--plain] [--missing] [--levels levels.json]

Setup (CPU, Python 3.10-3.12):
  pip install --index-url https://download.pytorch.org/whl/cpu torch
  pip install kokoro soundfile numpy
  pip install "en_core_web_sm @ https://huggingface.co/spacy/en_core_web_sm/resolve/main/en_core_web_sm-any-py3-none-any.whl"
  ffmpeg must be on PATH.  (espeak-ng is bundled through the espeakng-loader wheel.)

How the accents are made (the subtitle text is never changed):
  1. text -> phonemes with Kokoro's own English G2P (misaki), with a small lexicon for Italian names/words;
  2. a per-character dialect pass rewrites the PHONEMES (New York / Italian-American, Italian-born, Irish);
  3. each character speaks with a blend of Kokoro voice embeddings (Italian voice im_nicola mixed into American ones);
  4. ffmpeg post-FX per character (formant/pitch shift, EQ, compression, optional light saturation), loudnorm to -17 LUFS.
"""
import sys, os, re, json, subprocess, tempfile, shutil, warnings
warnings.filterwarnings('ignore')
import numpy as np, torch
torch.set_flush_denormal(True)            # without this CPU synthesis is ~20x slower on some hosts
import espeakng_loader as _e              # espeak-ng refuses data paths longer than ~160 chars: copy to a short one
if len(_e.get_data_path()) > 120:
    _s = os.path.join(tempfile.gettempdir(), 'esd')
    if not os.path.exists(_s): shutil.copytree(_e.get_data_path(), _s)
    _e.get_data_path = lambda: _s
from kokoro import KPipeline
import soundfile as sf

SR = 24000
# ---------------------------------------------------------------- cast
# voice: blend of Kokoro voices (weights are normalised); speed: Kokoro speed; acc: dialect profile + strength
# pitch: tape-style shift (<1 = deeper/bigger, tempo preserved); grit: light tanh saturation amount (0 = off)
CAST = {
 'vin':    dict(voice={'am_onyx':.50,'am_adam':.25,'im_nicola':.25}, speed=0.97, acc=('ny',2), pitch=0.95, grit=0),
 'sal':    dict(voice={'im_nicola':.45,'am_michael':.35,'am_santa':.20}, speed=0.90, acc=('ny',3), pitch=0.9, grit=.5),
 'don':    dict(voice={'im_nicola':.65,'bm_george':.35}, speed=0.82, acc=('it',3), pitch=0.86, grit=.5),
 'frank':  dict(voice={'am_fenrir':.70,'im_nicola':.30}, speed=0.98, acc=('ny',3), pitch=0.88, grit=.6),
 'nicky':  dict(voice={'am_puck':.45,'am_liam':.25,'im_nicola':.30}, speed=1.12, acc=('ny',3), pitch=1.07, grit=0),
 'tony':   dict(voice={'am_eric':.80,'im_nicola':.20}, speed=1.00, acc=('ny',2), pitch=0.99, grit=0),
 'rosa':   dict(voice={'af_kore':.50,'af_alloy':.35,'if_sara':.15}, speed=1.02, acc=('ny',1), pitch=1.03, grit=0),
 'paulie': dict(voice={'am_echo':.40,'am_puck':.30,'im_nicola':.30}, speed=1.10, acc=('ny',3), pitch=1.08, grit=0),
 'bell':   dict(voice={'bm_lewis':.45,'am_michael':.40,'im_nicola':.15}, speed=0.93, acc=('ny',0), pitch=0.96, grit=0),
 'declan': dict(voice={'bm_daniel':.50,'am_fenrir':.50}, speed=0.95, acc=('ir',2), pitch=0.91, grit=.3),
 'irish':  dict(voice={'bm_fable':.50,'am_echo':.50}, speed=1.02, acc=('ir',2), pitch=0.98, grit=0),
 'brooks': dict(voice={'am_michael':.70,'am_adam':.30}, speed=0.95, acc=('ny',0), pitch=0.97, grit=0),
 'kc':     dict(voice={'am_onyx':.60,'am_fenrir':.40}, speed=1.00, acc=('ny',0), pitch=0.92, grit=.3),
 'shop':   dict(voice={'am_santa':.65,'im_nicola':.35}, speed=0.95, acc=('ny',2), pitch=0.98, grit=0),
 'gino':   dict(voice={'bm_george':.60,'im_nicola':.40}, speed=0.94, acc=('ny',2), pitch=0.93, grit=0),
 'bomber': dict(voice={'am_liam':.70,'am_puck':.30}, speed=1.10, acc=('ny',0), pitch=1.03, grit=0),
}
DEFAULT = dict(voice={'am_michael':1}, speed=1.0, acc=('ny',0), pitch=1.0, grit=0)
# lines whose accent strength is lowered because speech recognition could no longer recover the subtitle (id -> level)
OVERRIDES = {"m01_outro_2": 0, "m01_c": 0, "m02_intro_0": 2, "m02_outro_0": 0, "m04_outro_1": 0, "m05_b": 0, "m05_c": 0, "m05_e": 0, "m10_c": 1, "m11_sal": 0, "m12_intro_0": 2, "m12_outro_3": 0, "m13_intro_0": 0, "m17_intro_3": 0, "m21_d": 1, "m21_e": 0}

# ---------------------------------------------------------------- pronunciation lexicon (Kokoro/misaki phonemes)
LEX = {
 'vincenzo':'vɪnʧˈɛnzO', "madonn":'mədˈɔn', 'caruso':'kəɹˈusO', "caruso's":'kəɹˈusOz', 'moretti':'mɔɹˈɛti', "moretti's":'mɔɹˈɛtiz',
 'bellanca':'bɛlˈɑŋkə', "bellanca's":'bɛlˈɑŋkəz', 'cannoli':'kənˈOli', 'paisan':'pIzˈɑn', 'nonna':'nˈOnə', 'grotta':'ɡɹˈɔtə',
 'potosi':'pətˈOsi', 'guinea':'ɡˈɪni', 'lombardo':'lɑmbˈɑɹdO', 'capisce':'kəpˈiʃ', 'vitale':'vɪtˈɑli', "vitale's":'vɪtˈɑliz',
 'salvatore':'sˌɑlvətˈɔɹA', "salvatore's":'sˌɑlvətˈɔɹAz', 'bavaro':'bəvˈɑɹO', 'gallo':'ɡˈælO', 'declan':'dˈɛklən',
 'regale':'ɹəɡˈɑlA', 'furia':'fˈʊɹiə', 'toro':'tˈɔɹO', 'quattra':'kwˈɑtɹə', 'ingol':'ˈɪŋɡəl', 'st':'sˈAnt', 'st.':'sˈAnt',
 'capo':'kˈɑpO', 'kingshighway':'kˈɪŋzhˌIwA', 'marconi':'mɑɹkˈOni', 'tamm':'tˈæm', 'macklind':'mˈæklɪnd', 'smg':'ˌɛsˌɛmʤˈi',
}
VOW = 'AIOWYaeiouæɑɒɔəɚɛɜɪʊʌᵻɐ'

# ---------------------------------------------------------------- dialect passes (word text, phonemes) -> phonemes
NY_WORDS = {  # level -> {word: phonemes}
 1: {'the':'də','that':'dæt',"that's":'dæts','this':'dɪs','them':'dɛm','these':'diz','those':'dOz'},
 2: {'they':'dA',"they're":'dɛɹ',"they'll":'dAl','there':'dɛɹ',"there's":'dɛɹz','then':'dɛn','than':'dən','with':'wɪt','and':'ən',
     'other':'ˈʌdəɹ','brother':'bɹˈʌdəɹ','mother':'mˈʌdəɹ','father':'fˈɑdəɹ','nothing':'nˈʌtɪn','something':'sˈʌmtɪn','because':'kəz'},
 3: {'you':'jə','your':'jəɹ',"you're":'jəɹ','for':'fə','of':'ə','about':'bˈWt','think':'tˈɪŋk','thing':'tˈɪŋ','things':'tˈɪŋz',
     'three':'tɹˈi','thirty':'tˈɜɾi','through':'tɹˈu','thanks':'tˈæŋks','thank':'tˈæŋk','what':'wˌʌt','just':'ʤəs','him':'ɪm','her':'əɹ'},
}
def ny(word, ph, lv):
    w = word.lower()
    for l in (3, 2, 1):
        if lv >= l and w in NY_WORDS[l]: return NY_WORDS[l][w]
    if lv >= 1 and w.endswith('ing') and len(w) > 4 and ph.endswith('ɪŋ'): ph = ph[:-2] + 'ɪn'       # runnin'
    if lv >= 2: ph = ph.replace('ð', 'd')                                                           # dese, dose, anudder
    if lv >= 3:
        ph = re.sub(r'θ(?=[ˈˌ]?[%s])' % VOW, 't', ph)                                               # t'ink
        ph = re.sub(r'əɹ$', 'ə', ph)                                                                # non-rhotic: fatha
        ph = re.sub(r'ɔɹ(?![ˈˌ]?[%s])' % VOW, 'ɔə', ph)                                             # fouah, doah
        ph = re.sub(r'(?<=ˈ)ɔ(?![ɹə])', 'ɔə', ph)                                                   # tawk, cawfee, bawss
    return ph
def it(word, ph, lv):
    ph = ph.replace('ð', 'd').replace('θ', 't')
    if lv >= 2:
        ph = re.sub(r'ɜɹ', 'ɛr', ph); ph = re.sub(r'əɹ', 'er', ph)
        ph = re.sub(r'ɹ', 'r', ph)                                                                  # rolled r
        ph = ph.replace('æ', 'a')
    if lv >= 3:
        ph = re.sub(r'(?<=ˈ)ɪ', 'i', ph)                                                            # "theeng"
        ph = ph.replace('ʊ', 'u').replace('ɑ', 'a')
        if word.lower() in ('the',): ph = 'da'
    return ph
def ir(word, ph, lv):
    w = word.lower()
    if w in ('my',) and lv >= 2: return 'mi'
    if w in ('you',) and lv >= 2: return 'jə'
    ph = ph.replace('ð', 'd')
    ph = re.sub(r'θ', 't', ph)
    if w.endswith('ing') and len(w) > 4 and ph.endswith('ɪŋ'): ph = ph[:-2] + 'ɪn'
    if lv >= 2: ph = ph.replace('ʌ', 'ʊ')                                                           # "bus" -> "buss"
    return ph
DIALECT = {'ny': ny, 'it': it, 'ir': ir}
PHRASES = [  # applied to the text before G2P for level >= 2 (TTS input only)
 (r"\bgoing to\b(?! (?:the|a|my|your|his|her)\b)", 'gonna'), (r'\bwant to\b', 'wanna'), (r'\bgot to\b', 'gotta'), (r'\bout of\b', 'outta'), (r'\bkind of\b', 'kinda'),
]

class Synth:
    def __init__(self):
        self.p = KPipeline(lang_code='a', repo_id='hexgrad/Kokoro-82M'); self.vc = {}
    def voice(self, mix):
        k = json.dumps(mix, sort_keys=True)
        if k not in self.vc:
            tot = sum(mix.values()); self.vc[k] = sum(self.p.load_voice(n) * (w / tot) for n, w in mix.items())
        return self.vc[k]
    def phonemes(self, text, kind, lv):
        if lv >= 2 and kind == 'ny':
            for a, b in PHRASES: text = re.sub(a, b, text, flags=re.I)
        text = re.sub(r'\s*(\.\.\.|…)\s*', ', ', text.replace("Madonn'", 'Madonn'))   # misaki's G2P can hang on an ellipsis
        text = re.sub(r',\s*$', '.', text); text = re.sub(r'^[,\s]+', '', text)
        text = re.sub(r'\b[A-Z]{3,}\b', lambda m: m.group(0) if m.group(0) in ('SMG',) else m.group(0).capitalize(), text)   # shouted words are not acronyms
        _, toks = self.p.g2p(text); out = []
        for t in toks:
            ph = t.phonemes or ''; w = t.text.lower()
            if w in LEX: ph = LEX[w]
            elif lv > 0 and re.search('[a-z]', w): ph = DIALECT[kind](t.text, ph, lv)
            out.append(ph + (' ' if t.whitespace else ''))
        return ''.join(out).strip()
    def say(self, text, cfg, lv=None, plain=False):
        kind, level = cfg['acc']; level = 0 if plain else (level if lv is None else lv)
        ps = self.phonemes(text, kind, level)
        with torch.inference_mode():
            chunks = [r.audio.numpy() for r in self.p.generate_from_tokens(ps[:500], voice=self.voice(cfg['voice']), speed=cfg['speed'])]
        return np.concatenate(chunks), ps

def post_fx(wav, mp3, cfg):
    f = cfg['pitch']; fl = []
    if abs(f - 1) > 1e-3: fl += [f'asetrate={int(SR*f)}', f'aresample={SR}', f'atempo={1/f:.5f}']
    fl += ['highpass=f=70', 'bass=g=%.1f:f=140:w=0.7' % (3 if f < 0.96 else 1.5), 'treble=g=-1:f=7000']
    if cfg['grit'] > 0:   # light tanh saturation = a little harmonic "gravel"; level-matched before loudnorm
        fl += [f"volume={1 + 2.2*cfg['grit']:.2f}", 'asoftclip=type=tanh', f"volume={1/(1 + 1.2*cfg['grit']):.2f}"]
    fl += ['acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=2', 'loudnorm=I=-17:TP=-2.5:LRA=9',
           f'aresample={SR}', 'apad=pad_dur=0.12']
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-af', ','.join(fl), '-ac', '1', '-ar', str(SR), '-c:a', 'libmp3lame', '-b:a', '48k', mp3], check=True)

def main():
    a = sys.argv[1:]; src, out = a[0], a[1]; os.makedirs(out, exist_ok=True)
    opt = lambda k: (a[a.index(k) + 1].split(',') if k in a else None)
    only, ids, plain, missing = opt('--only'), opt('--ids'), '--plain' in a, '--missing' in a
    levels = json.load(open(a[a.index('--levels') + 1])) if '--levels' in a else {}
    lines = json.load(open(src))['lines']; s = Synth(); log = {}
    tmp = tempfile.mkdtemp()
    for i, l in enumerate(lines):
        if only and l['who'] not in only: continue
        if ids and l['id'] not in ids: continue
        if missing and os.path.exists(os.path.join(out, l['id'] + '.mp3')): continue
        cfg = CAST.get(l['who'], DEFAULT); lv = levels.get(l['id'], OVERRIDES.get(l['id']))
        audio, ps = s.say(l['text'], cfg, lv, plain)
        wav = os.path.join(tmp, 'x.wav'); sf.write(wav, audio, SR)
        post_fx(wav, os.path.join(out, l['id'] + '.mp3'), cfg)
        log[l['id']] = dict(who=l['who'], text=l['text'], phonemes=ps, level=(0 if plain else (cfg['acc'][1] if lv is None else lv)))
        if i % 25 == 0: print(i, l['id'], ps, flush=True)
    old = {}
    lp = os.path.join(out, '_phonemes.json')
    if os.path.exists(lp) and (only or ids or missing): old = json.load(open(lp))
    old.update(log); json.dump(old, open(lp, 'w'), ensure_ascii=False, indent=0)
    shutil.rmtree(tmp)
if __name__ == '__main__': main()
