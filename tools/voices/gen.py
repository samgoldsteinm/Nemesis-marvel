# Regenerate fighter voice lines: python3 -m venv venv && venv/bin/pip install piper-tts numpy scipy librosa soundfile;
# download the Piper models listed in PERSONA into ./models (rhasspy/piper-voices), then
# MODE=all|intro|follow|break|story venv/bin/python gen.py [fighterIds...]   (NEW_ONLY=1 skips clips already in the
# manifest: use it after adding a fighter, so existing lines aren't re-recorded)
#   (follow = victory follow-ups, break = breakthrough
# lines, story = the Arcade story ladder in src/story.ts; OUT=dir writes the clips + a merged manifest elsewhere)
# Run it from the folder holding ./models; the repo is found from this script's location (or ROOT=...).
# Generates every intro line for every fighter with a persona voice treatment.
# Output: public/voices/<id>/<key>.mp3 + public/voices/manifest.json (file, duration, 30 fps mouth envelope).
import re, io, wave, json, os, subprocess, sys
import numpy as np
from scipy import signal
import librosa
from piper import PiperVoice, SynthesisConfig

ROOT = os.environ.get('ROOT') or os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.environ.get('OUT') or f'{ROOT}/public/voices'
SR = 22050
rng = np.random.default_rng(7)

src = open(f'{ROOT}/src/intro.ts', encoding='utf-8').read()
def strings(block):
    return [m.group(2) for m in re.finditer(r"""(['"])((?:\\.|(?!\1).)*)\1""", block)]
lines_block = src[src.index('const LINES'):src.index('};', src.index('const LINES'))]
LINES = {}
for m in re.finditer(r"(\w+): \[(.*?)\],", lines_block, re.S):
    LINES[m.group(1)] = [s.replace("\\'", "'") for s in strings(m.group(2))]
vs_block = src[src.index('const VERSUS'):src.index('};', src.index('const VERSUS'))]
VERSUS = {m.group(1): m.group(2).replace("\\'", "'") for m in re.finditer(r"'(\w+>\w+)': (?:\"|')(.*?)(?:\"|'),\n", vs_block)}
fo_block = src[src.index('const FOLLOW'):src.index('};', src.index('const FOLLOW'))]
FOLLOW = {}
for m in re.finditer(r"(\w+): \[(.*?)\],", fo_block, re.S):
    FOLLOW[m.group(1)] = [s.replace("\\'", "'") for s in strings(m.group(2))]
vf_block = src[src.index('const VERSUS_FOLLOW'):src.index('};', src.index('const VERSUS_FOLLOW'))]
br_block = src[src.index('const BREAK'):src.index('};', src.index('const BREAK'))]
BREAK = {}
for m in re.finditer(r"(\w+): \[(.*?)\],", br_block, re.S):
    BREAK[m.group(1)] = [s.replace("\\'", "'") for s in strings(m.group(2))]
VERSUS_FOLLOW = {m.group(1): m.group(2).replace("\\'", "'") for m in re.finditer(r"'(\w+>\w+)': (?:\"|')(.*?)(?:\"|'),\n", vf_block)}
MODE = os.environ.get('MODE', 'all')  # all | intro | follow (victory follow-ups) | break (breakthrough lines) | story
IDS = ['basalt', 'tether', 'aerin', 'shunt', 'vanta', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen']
# Story ladder (src/story.ts, or STORY=path): per player, 17 strings in order: premise, six fights (opponent line,
# player reply), the boss scene (Basalt Prime, player), ending text, ending line. Spoken lines become
# <speaker>/s_<player>_<tag>.mp3 with tags f<i>o / f<i>p, bo / bp, end (see storyLines in story.ts).
STORY_LINES = {fid: [] for fid in IDS}  # speaker -> [(key, text)]
story_path = os.environ.get('STORY') or f'{ROOT}/src/story.ts'
if os.path.exists(story_path):
    ssrc = open(story_path, encoding='utf-8').read()
    sblock = ssrc[ssrc.index('export const STORY'):]
    sblock = sblock[:sblock.index('\n};')]  # the table only (code after it has strings too)
    starts = [(m.start(), m.group(1)) for m in re.finditer(r"\n  (\w+): \{\n", sblock)]
    for n, (at, pid) in enumerate(starts):
        body = sblock[at:starts[n + 1][0] if n + 1 < len(starts) else len(sblock)]
        st = [x.replace("\\'", "'") for x in strings(body)]
        if len(st) != 17: raise SystemExit(f'story {pid}: expected 17 strings, got {len(st)}')
        LAD = {'basalt': ['shunt', 'ember', 'tether', 'vanta', 'rift', 'aerin'], 'tether': ['vanta', 'rift', 'aerin', 'magna', 'shunt', 'ember'],
               'aerin': ['magna', 'shunt', 'ember', 'tether', 'vanta', 'rift'], 'shunt': ['ember', 'tether', 'vanta', 'rift', 'aerin', 'magna'],
               'vanta': ['rift', 'aerin', 'magna', 'shunt', 'ember', 'tether'], 'magna': ['shunt', 'ember', 'tether', 'vanta', 'rift', 'aerin'],
               'ember': ['tether', 'vanta', 'rift', 'aerin', 'magna', 'shunt'], 'rift': ['aerin', 'magna', 'shunt', 'ember', 'tether', 'vanta'],
               'rime': ['hackle', 'ember', 'tether', 'magna', 'shunt', 'vanta'], 'hackle': ['vanta', 'rime', 'rift', 'aerin', 'magna', 'ember'],
               'wren': ['decibel', 'tether', 'aerin', 'rime', 'rift', 'vanta'], 'decibel': ['wren', 'ember', 'shunt', 'hackle', 'magna', 'tether'],
               'quanta': ['coil', 'hackle', 'aerin', 'shunt', 'magna', 'ember'], 'coil': ['wren', 'ember', 'tether', 'rime', 'vanta', 'rift'],
               'winch': ['lumen', 'hackle', 'magna', 'coil', 'ember', 'shunt'], 'lumen': ['winch', 'rift', 'shunt', 'aerin', 'decibel', 'wren']}[pid]
        for i, opp in enumerate(LAD):
            STORY_LINES[opp].append((f's_{pid}_f{i}o', st[1 + i * 2]))
            STORY_LINES[pid].append((f's_{pid}_f{i}p', st[2 + i * 2]))
        STORY_LINES['basalt'].append((f's_{pid}_bo', st[13]))
        STORY_LINES[pid].append((f's_{pid}_bp', st[14]))
        STORY_LINES[pid].append((f's_{pid}_end', st[16]))
NAME = {i: i.capitalize() for i in IDS}
# Spellings fed to one fighter's voice where its model mispronounces a word (Quanta said "Bisalt").
SAY = {'quanta': {'Basalt': 'Buh-salt'}}
def respell(fid, text):
    for a, b in SAY.get(fid, {}).items(): text = text.replace(a, b)
    return text

# ---------------------------------------------------------------- DSP helpers
def bq(x, kind, f, order=2):
    sos = signal.butter(order, f, kind, fs=SR, output='sos'); return signal.sosfilt(sos, x)
def reverb(x, secs, mix, damp=4000, pre=0.012):
    n = int(secs * SR); t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-t * 6.9 / secs)
    ir = bq(ir, 'low', damp); ir[:int(pre * SR)] = 0; ir /= np.sqrt((ir ** 2).sum())
    wet = signal.fftconvolve(x, ir)[:len(x) + n]
    dry = np.concatenate([x, np.zeros(n)])[:len(wet)]
    y = dry * (1 - mix) + wet * mix * 0.9
    return y
def drive(x, k, mix=1.0):
    y = np.tanh(x * k) / np.tanh(k); return x * (1 - mix) + y * mix
def shift(x, st):
    return librosa.effects.pitch_shift(x.astype(np.float32), sr=SR, n_steps=st, bins_per_octave=12)
def env_follow(x, ms=20):
    a = np.abs(x); n = max(1, int(SR * ms / 1000)); return np.convolve(a, np.ones(n) / n, 'same')
def echo(x, d, fb, n=4, mix=0.35, lp=3000):
    y = np.concatenate([x, np.zeros(int(d * SR * n))]); out = y.copy(); tap = y.copy()
    for i in range(1, n + 1):
        tap = np.roll(tap, int(d * SR)); tap[:int(d * SR)] = 0; tap = bq(tap, 'low', lp) * fb
        out += tap * mix
    return out
def comb(x, ms, fb):
    d = int(SR * ms / 1000); y = x.copy()
    for i in range(d, len(y)): y[i] += fb * y[i - d]
    return y
def crackle(n, rate, amp, hp=2000):
    c = np.zeros(n); idx = rng.random(n) < rate / SR
    c[idx] = rng.standard_normal(idx.sum()) * amp
    return bq(c, 'high', hp)

# ---------------------------------------------------------------- personas
def P_basalt(x):   # rock golem, intelligible: deep but clear, light gravel, short stone room, presence lift
    y = librosa.effects.time_stretch(x.astype(np.float32), rate=0.95)
    y = shift(y, -4.5)
    e = env_follow(y, 30)
    # Octave-down only on the stressed (loud) parts, and quiet.
    stress = np.clip((e / (e.max() + 1e-9) - 0.45) * 3, 0, 1)
    y = y + 0.18 * shift(y, -12)[:len(y)] * stress
    grav = bq(rng.standard_normal(len(y)), 'band', [120, 700]) * e * 0.18
    y = drive(y + grav, 1.6, 0.35)
    # Presence: lift 2-4 kHz so consonants cut through; keep the top end soft.
    y = y + 0.55 * bq(y, 'band', [2000, 4000])
    y = bq(y, 'low', 6000)
    y = y + bq(rng.standard_normal(len(y)), 'low', 70) * e * 0.3  # faint sub rumble
    return reverb(y, 0.7, 0.14, damp=3500, pre=0.04)
def P_tether(x):   # young, quick, cocky; light mask muffle
    y = shift(x, 1.5)
    y = bq(y, 'low', 6500)
    return reverb(y, 0.35, 0.1)
def P_aerin(x):    # storm sorceress: airy hall, faint electric crackle
    y = shift(x, -0.5)
    air = bq(y, 'high', 5000) * 0.35
    y = y + air
    y = y + crackle(len(y), 22, 0.35, 3000) * env_follow(y, 40) * 4
    return reverb(y, 1.2, 0.26, damp=7000)
def P_shunt(x):    # rebreather/radio: band-limited, light grit, breath
    y = shift(x, -1)
    y = bq(y, 'band', [320, 3300], 3)
    y = drive(y, 3.0, 0.45)
    breath = bq(rng.standard_normal(len(y)), 'band', [1500, 6000]) * 0.008
    y = y + breath * (env_follow(y, 80) < 0.02)
    return reverb(y, 0.25, 0.08)
def P_vanta(x):    # sultry, raspy, purr on loud parts
    y = librosa.effects.time_stretch(x.astype(np.float32), rate=0.93)
    y = shift(y, -1)
    e = env_follow(y, 25); t = np.arange(len(y)) / SR
    purr = 1 + 0.22 * np.sin(2 * np.pi * 27 * t) * np.clip(e / (e.max() + 1e-9) * 2.5, 0, 1)
    rasp = bq(rng.standard_normal(len(y)), 'band', [2500, 7000]) * e * 0.1
    y = drive(y * purr + rasp, 1.6, 0.35)
    return reverb(y, 0.6, 0.14)
def P_magna(x):    # commanding, helmet resonance: comb + subtle ring mod
    y = shift(x, -1.5)
    t = np.arange(len(y)) / SR
    ring = y * np.sin(2 * np.pi * 55 * t)
    y = 0.82 * y + 0.18 * ring
    y = comb(y, 4.2, 0.35) * 0.7
    y = drive(y, 1.4, 0.3)
    return reverb(y, 0.9, 0.18, damp=5000)
def P_ember(x):    # demon: octave-down double, growl AM, fire crackle bed
    y = shift(x, -4)
    y = y + 0.65 * shift(x, -12)[:len(y)]
    t = np.arange(len(y)) / SR; e = env_follow(y, 25)
    y = y * (1 + 0.3 * np.sin(2 * np.pi * 38 * t))
    y = drive(y, 3.0, 0.55)
    fire = bq(crackle(len(y), 60, 1.0, 800) + bq(rng.standard_normal(len(y)), 'low', 600) * 0.15, 'low', 6000) * 0.12
    y = y + fire * (0.4 + e / (e.max() + 1e-9))
    return reverb(y, 1.0, 0.2, damp=3500)
def P_rift(x):     # eerie: soft whisper layer, ghostly chorus, portal ping-pong echo
    e = env_follow(x, 20)
    whisper = bq(rng.standard_normal(len(x)), 'band', [2000, 7000]) * e * 0.25
    t = np.arange(len(x)) / SR
    d = (0.016 + 0.004 * np.sin(2 * np.pi * 0.7 * t)) * SR
    idx = np.clip(np.arange(len(x)) - d, 0, len(x) - 1)
    chorus = np.interp(idx, np.arange(len(x)), x)
    y = 0.8 * x + 0.35 * chorus + whisper
    y = echo(y, 0.19, 0.5, n=3, mix=0.38, lp=4000)
    return reverb(y, 1.2, 0.22, damp=6000)
def P_rime(x):     # cool and precise: slight chill shimmer (high air + faint chorus), clean cold hall
    y = shift(x, 0.5)
    t = np.arange(len(y)) / SR
    d = (0.008 + 0.002 * np.sin(2 * np.pi * 0.5 * t)) * SR
    chorus = np.interp(np.clip(np.arange(len(y)) - d, 0, len(y) - 1), np.arange(len(y)), y)
    y = 0.85 * y + 0.2 * chorus + 0.3 * bq(y, 'high', 6000)
    return reverb(y, 1.1, 0.2, damp=8000)
def P_gravel(x):   # Hackle's first treatment (now Winch's voice): a step down, gravel, growl on loud parts, small room
    y = shift(x, -2.5)
    e = env_follow(y, 25); t = np.arange(len(y)) / SR
    growl = 1 + 0.18 * np.sin(2 * np.pi * 31 * t) * np.clip(e / (e.max() + 1e-9) * 2.5, 0, 1)
    grav = bq(rng.standard_normal(len(y)), 'band', [300, 2500]) * e * 0.12
    y = drive(y * growl + grav, 2.2, 0.4)
    y = y + 0.35 * bq(y, 'band', [1800, 3500])
    return reverb(y, 0.4, 0.1, damp=4000)
def P_hackle(x):   # gruff but clear and smooth: no pitch shift or amplitude wobble (both made it choppy);
    # a little breath in the upper mids, light saturation, chest, short room
    e = env_follow(x, 30)
    rasp = bq(rng.standard_normal(len(x)), 'band', [1500, 5000]) * e * 0.05
    y = drive(x + rasp, 1.35, 0.16)
    y = y + 0.25 * bq(y, 'band', [100, 280])
    return reverb(y, 0.3, 0.07, damp=6000)
def P_wren(x):     # bright and quick, a breath of wind on the tail
    y = shift(x, 1.0)
    e = env_follow(y, 40)
    wind = bq(rng.standard_normal(len(y)), 'band', [600, 2500]) * (0.02 + 0.06 * (e < e.max() * 0.15))
    return reverb(y + wind, 0.5, 0.12, damp=7000)
def P_decibel(x):  # a stage voice: light grit (less drive than before, which made it buzz), mid push, a big room
    y = drive(x, 1.7, 0.25)
    y = y + 0.25 * bq(y, 'band', [1200, 3200]) + 0.12 * bq(y, 'band', [180, 400])
    return reverb(y, 1.0, 0.17, damp=6000)
def P_quanta(x):   # quick and dry, a faint lab-room shimmer
    y = shift(x, -0.5)
    t = np.arange(len(y)) / SR
    y = y * (1 + 0.04 * np.sin(2 * np.pi * 6 * t))
    return reverb(y, 0.45, 0.12, damp=7000)
def P_coil(x):     # bouncy: a springy wobble on vowels
    y = shift(x, 1.0)
    t = np.arange(len(y)) / SR; e = env_follow(y, 30)
    wob = np.sin(2 * np.pi * 7 * t) * np.clip(e / (e.max() + 1e-9) * 2, 0, 1) * 0.0025 * SR
    idx = np.clip(np.arange(len(y)) - wob - 0.003 * SR, 0, len(y) - 1)
    y = np.interp(idx, np.arange(len(y)), y)
    return reverb(y, 0.4, 0.1)
def P_winch(x):    # quick, a little radio buzz
    y = bq(x, 'band', [250, 4200], 2)
    y = drive(y, 1.8, 0.3)
    t = np.arange(len(y)) / SR
    y = y + 0.01 * np.sin(2 * np.pi * 120 * t) * (env_follow(y, 30) > 0.02)
    return reverb(y, 0.3, 0.08)
def P_lumen(x):    # airy, a slight chorus, bright hall
    t = np.arange(len(x)) / SR
    d = (0.012 + 0.003 * np.sin(2 * np.pi * 0.8 * t)) * SR
    chorus = np.interp(np.clip(np.arange(len(x)) - d, 0, len(x) - 1), np.arange(len(x)), x)
    y = 0.8 * x + 0.3 * chorus + 0.25 * bq(x, 'high', 5500)
    return reverb(y, 1.3, 0.24, damp=9000)
# Voice models: only ones whose data and base model allow commercial use (see public/voices/LICENSE.txt).
# en_US-arctic-medium speakers (CMU ARCTIC licence): 1 rms (Hackle), 3 ksp (Quanta), 7 bdl (Winch).
PERSONA = {
    'basalt': ('en_US-john-medium', SynthesisConfig(length_scale=1.12, noise_scale=0.55, noise_w_scale=0.7), P_basalt),
    'tether': ('en_US-bryce-medium', SynthesisConfig(length_scale=0.88, noise_scale=0.7, noise_w_scale=0.9), P_tether),
    'aerin': ('en_GB-cori-high', SynthesisConfig(length_scale=1.0, noise_scale=0.6, noise_w_scale=0.8), P_aerin),
    'shunt': ('en_US-mike-medium', SynthesisConfig(length_scale=1.02, noise_scale=0.5, noise_w_scale=0.6), P_shunt),
    'vanta': ('en_US-kristin-medium', SynthesisConfig(length_scale=1.06, noise_scale=0.7, noise_w_scale=0.9), P_vanta),
    'magna': ('en_US-norman-medium', SynthesisConfig(length_scale=1.08, noise_scale=0.5, noise_w_scale=0.6), P_magna),
    'ember': ('en_US-joe-medium', SynthesisConfig(length_scale=1.05, noise_scale=0.6, noise_w_scale=0.8), P_ember),
    'rift': ('en_GB-alba-medium', SynthesisConfig(length_scale=1.08, noise_scale=0.6, noise_w_scale=0.8), P_rift),
    'rime': ('en_GB-jenny_dioco-medium', SynthesisConfig(length_scale=1.04, noise_scale=0.5, noise_w_scale=0.6), P_rime),
    'winch': ('en_US-arctic-medium', SynthesisConfig(speaker_id=1, length_scale=1.02, noise_scale=0.65, noise_w_scale=0.8), P_gravel),
    'lumen': ('en_US-kathleen-medium', SynthesisConfig(length_scale=1.04, noise_scale=0.5, noise_w_scale=0.6), P_lumen),
    'quanta': ('en_US-libritts-high', SynthesisConfig(speaker_id=198, length_scale=0.95, noise_scale=0.6, noise_w_scale=0.7), P_quanta),
    'coil': ('en_GB-northern_english_male-medium', SynthesisConfig(length_scale=0.94, noise_scale=0.7, noise_w_scale=0.9), P_coil),
    'wren': ('en_US-amy-medium', SynthesisConfig(length_scale=0.92, noise_scale=0.7, noise_w_scale=0.9), P_wren),
    'decibel': ('en_US-ljspeech-high', SynthesisConfig(length_scale=0.98, noise_scale=0.667, noise_w_scale=0.8), P_decibel),
    'hackle': ('en_US-libritts-high', SynthesisConfig(speaker_id=687, length_scale=1.04, noise_scale=0.6, noise_w_scale=0.6), P_hackle),
}

def synth(v, text, cfg):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w: v.synthesize_wav(text, w, syn_config=cfg)
    buf.seek(0)
    with wave.open(buf) as w:
        assert w.getframerate() == SR
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64) / 32768
    return squeeze_gaps(x)

def squeeze_gaps(x, max_gap=0.22, thr=0.012):
    # Shorten long pauses between sentences (Piper leaves ~0.5-0.8 s) so lines stay punchy.
    e = env_follow(x, 15); quiet = e < thr
    out = []; i = 0; n = len(x); keep = int(max_gap * SR)
    while i < n:
        if quiet[i]:
            j = i
            while j < n and quiet[j]: j += 1
            seg = x[i:j]
            out.append(seg if j - i <= keep or i == 0 or j == n else np.concatenate([seg[:keep // 2], seg[-keep // 2:]]))
            i = j
        else:
            j = i
            while j < n and not quiet[j]: j += 1
            out.append(x[i:j]); i = j
    return np.concatenate(out)

def finish(y):
    y = bq(y, 'high', 60)
    # trim trailing silence (keep reverb tail up to -50 dB)
    a = env_follow(y, 30); keep = np.where(a > a.max() * 0.003)[0]
    y = y[: keep[-1] + int(0.05 * SR)] if len(keep) else y
    # loudness: RMS of voiced part to ~ -18 dBFS, then peak limit to -1 dBFS
    v = y[env_follow(y, 50) > 0.05 * np.abs(y).max()]
    rms = np.sqrt((v ** 2).mean()) if len(v) else 1e-3
    y = y * (10 ** (-18 / 20) / rms)
    pk = np.abs(y).max(); lim = 10 ** (-1 / 20)
    if pk > lim: y = np.tanh(y / pk * 1.2) / np.tanh(1.2) * lim
    fade = int(0.02 * SR); y[-fade:] *= np.linspace(1, 0, fade)
    return y

def mouth(y):
    # 30 fps mouth openness from the speech band envelope, 0..9
    sp = bq(y, 'band', [200, 3500]); e = env_follow(sp, 25)
    hop = SR // 30; frames = np.array([e[i:i + hop].mean() for i in range(0, len(e), hop)])
    frames = frames / (np.percentile(frames, 95) + 1e-9)
    frames = np.clip((frames - 0.08) * 1.25, 0, 1)
    return ''.join(str(int(round(v * 9))) for v in frames)

def encode(y, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pcm = (np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes()
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-',
                    '-c:a', 'libmp3lame', '-b:a', '32k', path], input=pcm, check=True)

manifest = {}
wav_samples = {}
NEW_ONLY = os.environ.get('NEW_ONLY') == '1'
have = json.load(open(f'{OUT}/manifest.json', encoding='utf-8')) if NEW_ONLY and os.path.exists(f'{OUT}/manifest.json') else {}
only = sys.argv[1:] or IDS
for fid in only:
    model, cfg, fx = PERSONA[fid]
    v = PiperVoice.load(f'models/{model}.onnx')
    jobs = []
    # Intro lines (l<i>, l<i>_<opp>, vs_<opp>) and victory follow-ups (same keys prefixed with w_).
    for pre, table, vs in ([('', LINES, VERSUS)] if MODE == 'intro' else []) + ([('', LINES, VERSUS), ('w_', FOLLOW, VERSUS_FOLLOW)] if MODE == 'all' else []) + ([('w_', FOLLOW, VERSUS_FOLLOW)] if MODE == 'follow' else []):
        for i, line in enumerate(table[fid]):
            if '{o}' in line:
                for o in IDS: jobs.append((f'{pre}l{i}_{o}', line.replace('{o}', NAME[o])))
            else: jobs.append((f'{pre}l{i}', line))
        for k, line in vs.items():
            a, b = k.split('>')
            if a == fid: jobs.append((f'{pre}vs_{b}', line))
    # Breakthrough lines: b<i>, b<i>_<opponent>.
    if MODE in ('all', 'break'):
        for i, line in enumerate(BREAK.get(fid, [])):
            if '{o}' in line:
                for o in IDS:
                    if o != fid: jobs.append((f'b{i}_{o}', line.replace('{o}', NAME[o])))
            else: jobs.append((f'b{i}', line))
    if MODE == 'story': jobs += STORY_LINES[fid]
    entries = {}
    if NEW_ONLY: jobs = [(k, t) for k, t in jobs if k not in have.get(fid, {})]
    for key, text in jobs:
        y = finish(fx(synth(v, respell(fid, text), cfg)))
        path = f'{OUT}/{fid}/{key}.mp3'
        encode(y, path)
        mm = mouth(y); idx = [i for i, c in enumerate(mm) if int(c) >= 2]
        entries[key] = {'f': f'voices/{fid}/{key}.mp3', 'd': round(len(y) / SR, 2), 's': round((idx[-1] + 1) / 30, 2) if idx else round(len(y) / SR, 2), 'm': mm}
        if fid not in wav_samples: wav_samples[fid] = y
        if key.startswith('w_') and f'{fid}_w' not in wav_samples: wav_samples[f'{fid}_w'] = y
    manifest[fid] = entries
    print(fid, model, len(jobs), 'clips', flush=True)

mpath = f'{OUT}/manifest.json'
old = json.load(open(mpath, encoding='utf-8')) if os.path.exists(mpath) else {}
for fid, e in manifest.items(): old.setdefault(fid, {}).update(e)
json.dump(old, open(mpath, 'w', encoding='utf-8'), separators=(',', ':'))
os.makedirs('samples', exist_ok=True)
import soundfile as sf
for fid, y in wav_samples.items(): sf.write(f'samples/{fid}.wav', y, SR)
