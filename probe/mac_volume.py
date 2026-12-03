# Throwaway probe (GRIM-102): what CoreAudio lets a plain script do to the output volume.
import ctypes as C, subprocess, sys, time, re, os

ca = C.CDLL("/System/Library/Frameworks/CoreAudio.framework/CoreAudio")
cf = C.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
class Addr(C.Structure):
    _fields_ = [("sel", C.c_uint32), ("scope", C.c_uint32), ("el", C.c_uint32)]
four = lambda s: int.from_bytes(s.encode(), "big")
def addr(sel, scope="glob", el=0): return C.byref(Addr(four(sel), four(scope), el))
for f in ("AudioObjectGetPropertyData", "AudioObjectSetPropertyData", "AudioObjectGetPropertyDataSize", "AudioObjectIsPropertySettable"): getattr(ca, f).restype = C.c_int32
ca.AudioObjectHasProperty.restype = C.c_ubyte
def has(o, a): return bool(ca.AudioObjectHasProperty(C.c_uint32(o), a))
def settable(o, a):
    b = C.c_ubyte(0); r = ca.AudioObjectIsPropertySettable(C.c_uint32(o), a, C.byref(b)); return r == 0 and bool(b.value)
def get(o, a, t):
    v = t(0); n = C.c_uint32(C.sizeof(t)); r = ca.AudioObjectGetPropertyData(C.c_uint32(o), a, 0, None, C.byref(n), C.byref(v)); return None if r else v.value
def put(o, a, v): return ca.AudioObjectSetPropertyData(C.c_uint32(o), a, 0, None, C.c_uint32(C.sizeof(v)), C.byref(v))
def name(o):
    p = C.c_void_p(0); n = C.c_uint32(8)
    if ca.AudioObjectGetPropertyData(C.c_uint32(o), addr("lnam"), 0, None, C.byref(n), C.byref(p)): return "?"
    b = C.create_string_buffer(256); cf.CFStringGetCString(p, b, 256, 0x08000100); return b.value.decode()
def devices():
    n = C.c_uint32(0); ca.AudioObjectGetPropertyDataSize(C.c_uint32(1), addr("dev#"), 0, None, C.byref(n))
    a = (C.c_uint32 * (n.value // 4))(); ca.AudioObjectGetPropertyData(C.c_uint32(1), addr("dev#"), 0, None, C.byref(n), a); return list(a)
def describe(o):
    print(f"device {name(o)!r}")
    for sel in ("vmvc", "volm", "vold", "mute"):
        for el in (0, 1, 2):
            a = addr(sel, "outp", el)
            if has(o, a): print(f"   {sel} el={el} settable={settable(o, a)} value={get(o, a, C.c_uint32 if sel == 'mute' else C.c_float)}")
def level(sec=1.5):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-f", "avfoundation", "-i", ":BlackHole 2ch", "-t", str(sec), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True, timeout=30)
    m = re.search(r"mean_volume: (\S+) dB", r.stderr); return m.group(1) if m else "no level: " + r.stderr[-300:]

ds = devices()
print("default output:", get(1, addr("dOut"), C.c_uint32), "devices:", [name(d) for d in ds])
for d in ds: describe(d)
bh = [d for d in ds if "BlackHole" in name(d)]
if not bh: sys.exit("no BlackHole")
bh = bh[0]
for s in ("dOut", "sOut", "dIn "): print("make BlackHole", s, put(1, addr(s), C.c_uint32(bh)))
time.sleep(1)
vm = addr("vmvc", "outp", 0)
print("start volume", get(bh, vm, C.c_float)); print("set 1.0 ->", put(bh, vm, C.c_float(1.0)), get(bh, vm, C.c_float))
def tone(gain, f): return subprocess.Popen(["afplay", f"/tmp/{f}.wav", "-v", str(gain)])
for f, hz in (("other", 500), ("voice", 2000)): subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"sine=f={hz}:d=40:r=48000", "-ac", "2", f"/tmp/{f}.wav"], check=True)
p = tone(1, "other"); time.sleep(1.5)
print("other at full volume:", level())
# -6 dB through the device's own curve
def db_to_scalar(db):
    for el in (0, 1):
        a = addr("db2v", "outp", el)
        if has(bh, a):
            v = C.c_float(db); n = C.c_uint32(4); r = ca.AudioObjectGetPropertyData(C.c_uint32(bh), a, 0, None, C.byref(n), C.byref(v)); return r, v.value, el
    return None
def scalar_to_db(s):
    for el in (0, 1):
        a = addr("v2db", "outp", el)
        if has(bh, a):
            v = C.c_float(s); n = C.c_uint32(4); r = ca.AudioObjectGetPropertyData(C.c_uint32(bh), a, 0, None, C.byref(n), C.byref(v)); return r, v.value, el
    return None
d0 = scalar_to_db(1.0); print("scalar 1.0 in dB (status, dB, element):", d0)
t = db_to_scalar((d0[1] if d0 else 0) - 6); print("6 dB lower as a scalar:", t)
if t:
    t0 = time.perf_counter(); r = put(bh, vm, C.c_float(t[1])); dt = (time.perf_counter() - t0) * 1000
    print("set", r, "in ms", round(dt, 2), "now", get(bh, vm, C.c_float)); time.sleep(.5)
    print("other, 6 dB lower:", level())
p.kill(); time.sleep(.5)
v = tone(2, "voice"); time.sleep(1.5); print("voice at +6 dB, volume lowered:", level()); v.kill()
put(bh, vm, C.c_float(1.0)); time.sleep(.5)
v = tone(1, "voice"); time.sleep(1.5); print("voice at 0 dB, volume full:", level()); v.kill()
