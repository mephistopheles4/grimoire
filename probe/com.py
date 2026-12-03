# Prototype: Windows audio sessions from Python's standard library alone.
# Reads every session. Writes ONLY to a session whose program is ffduck-test.exe.
import ctypes as C, sys, time, uuid
from ctypes import wintypes as W

ole = C.OleDLL("ole32")
def guid(s): return (C.c_ubyte * 16).from_buffer_copy(uuid.UUID(s).bytes_le)
def call(p, i, *args):
    """Method i of the COM object p; args are (ctype, value) pairs. Returns the HRESULT."""
    table = C.cast(C.cast(p, C.POINTER(C.c_void_p))[0], C.POINTER(C.c_void_p))
    return C.WINFUNCTYPE(C.c_long, C.c_void_p, *[t for t, _ in args])(table[i])(p, *[v for _, v in args])
def out(p, i, *args, t=C.c_void_p):
    v = t(); hr = call(p, i, *args, (C.c_void_p, C.addressof(v)))
    if hr < 0: raise OSError(hex(hr & 0xFFFFFFFF))
    return v
def query(p, iid): g = guid(iid); return out(p, 0, (C.c_void_p, C.addressof(g)))
def text(v): s = C.wstring_at(v.value); C.windll.ole32.CoTaskMemFree(v); return s
def free(p): call(p, 2)

class PV(C.Structure): _fields_ = [("vt", C.c_ushort), ("r", C.c_ushort * 3), ("p", C.c_void_p), ("q", C.c_void_p)]
class PK(C.Structure): _fields_ = [("f", C.c_ubyte * 16), ("pid", C.c_ulong)]
def enumerator_name(dev):
    store = out(dev, 4, (C.c_long, 0)); k = PK(guid("a45c254e-df1c-4efd-8020-67d146a850e0"), 24); v = PV()
    call(store, 5, (C.c_void_p, C.addressof(k)), (C.c_void_p, C.addressof(v)))
    s = C.wstring_at(v.p) if v.vt == 31 else "?"; C.windll.ole32.PropVariantClear(C.byref(v)); free(store); return s

ole.CoInitializeEx(None, 0)
en = C.c_void_p(); a, b = guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), guid("A95664D2-9614-4F35-A746-DE8DB63617E6")
ole.CoCreateInstance(a, None, 23, b, C.byref(en))
def walk(lower=None):
    rows = []
    devs = out(en, 3, (C.c_long, 0), (C.c_long, 1))  # EnumAudioEndpoints(eRender, ACTIVE)
    for i in range(out(devs, 3, t=C.c_uint).value):
        dev = out(devs, 4, (C.c_uint, i)); kind = enumerator_name(dev); g = guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")
        mgr = out(dev, 3, (C.c_void_p, C.addressof(g)), (C.c_ulong, 23), (C.c_void_p, None))
        ses = out(mgr, 5)
        for j in range(out(ses, 3, t=C.c_int).value):
            c1 = out(ses, 4, (C.c_int, j)); c2 = query(c1, "bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"); vol = query(c1, "87CE5498-68D6-44E5-9215-6DA47EF883D8")
            state = out(c2, 3, t=C.c_int).value; ident = text(out(c2, 12))
            exe = ident.split("|", 1)[-1].split("%b")[0].rsplit("\\", 1)[-1]
            level = out(vol, 4, t=C.c_float).value; muted = out(vol, 6, t=C.c_int).value
            if lower is not None and exe == "ffduck-test.exe":
                z = guid("00000000-0000-0000-0000-000000000000"); call(vol, 3, (C.c_float, lower), (C.c_void_p, C.addressof(z))); level = out(vol, 4, t=C.c_float).value
            rows.append((kind, exe, state, round(level, 3), muted, hash(ident) if exe != "ffduck-test.exe" else ident[-60:]))
            for p in (c1, c2, vol): free(p)
        for p in (ses, mgr, dev): free(p)
    free(devs); return rows

t = time.perf_counter(); rows = walk(); first = time.perf_counter() - t
t = time.perf_counter(); rows = walk(float(sys.argv[1]) if len(sys.argv) > 1 else None); again = time.perf_counter() - t
print(f"{len(rows)} sessions, first walk {first*1000:.0f} ms, second {again*1000:.0f} ms")
for r in rows:
    if r[1] == "ffduck-test.exe" or len(sys.argv) < 2: print("  ", *r[:5], r[5] if r[1] == "ffduck-test.exe" else "")
