# Watches the default output on macOS (docs/spec/0012, S4), for the steady
# player. Asks CoreAudio every 250 ms and writes two fixed words to stdout, one a
# line: `changed` when the default output is another one, then `lost` once the
# output used before is no longer there. It never writes a device's name or id.
# It opens no audio stream and no connection, imports the standard library only,
# and exits when stdin closes, so it ends with the listener. A first read that
# fails ends it with an error.
import ctypes
import os
import select
import sys

SYSTEM = 1  # kAudioObjectSystemObject
NONE = 0  # kAudioObjectUnknown: no output at all


class Address(ctypes.Structure):
    _fields_ = [("selector", ctypes.c_uint32), ("scope", ctypes.c_uint32), ("element", ctypes.c_uint32)]


def address(selector):
    return ctypes.byref(Address(int.from_bytes(selector, "big"), int.from_bytes(b"glob", "big"), 0))


audio = ctypes.CDLL("/System/Library/Frameworks/CoreAudio.framework/CoreAudio")
get = audio.AudioObjectGetPropertyData
get.argtypes = [ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
get.restype = ctypes.c_int32
put = audio.AudioObjectSetPropertyData
put.argtypes = [ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p]
put.restype = ctypes.c_int32


def read(obj, selector):
    """A 32-bit property, or None when CoreAudio does not answer."""
    value = ctypes.c_uint32(0)
    size = ctypes.c_uint32(4)
    failed = get(obj, address(selector), 0, None, ctypes.byref(size), ctypes.byref(value))
    return None if failed else value.value


def say(word):
    sys.stdout.write(word + "\n")
    sys.stdout.flush()


def main():
    # This process has no run loop, so CoreAudio must use a thread of its own, or
    # it may go on answering with what was true at the start. A refusal is fine.
    no_loop = ctypes.c_void_p(None)
    put(SYSTEM, address(b"rnlp"), 0, None, ctypes.sizeof(no_loop), ctypes.byref(no_loop))
    now = read(SYSTEM, b"dOut")
    if now is None:
        sys.exit("no answer from CoreAudio")
    before = NONE  # the output left last, until it is reported lost
    while True:
        if select.select([0], [], [], 0.25)[0] and not os.read(0, 4096):
            return
        found = read(SYSTEM, b"dOut")
        if found is not None and found != now:
            before, now = now, found
            say("changed")
        if before != NONE and not read(before, b"livn"):
            before = NONE
            say("lost")


if __name__ == "__main__":
    try:
        main()
    except (BrokenPipeError, KeyboardInterrupt):
        os._exit(0)
