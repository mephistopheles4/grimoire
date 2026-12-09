# Everything the default speaker plays, as 16 kHz mono 16-bit PCM on stdout,
# for the echo canceller's reference (docs/spec/incantation/03-modules.md). WASAPI loopback,
# shared mode, through COM interop compiled here: nothing to install. Writes the
# magic LBK1 once capture runs. While nothing plays, Windows sends no packets and
# this writes nothing; the listener pads the gap with silence. The samples go to
# stdout only and are never written to a file.
#
# It follows the default output (incantation C23): every 500 ms it asks for it,
# moves the capture when it is another one, and writes fixed words to stderr, one
# a line, with no device name or id:
#   changed   the default output is another one, or there is none now
#   lost      the output used before the last change is no longer there
#   closed    nothing is being captured; tried again at the next 500 ms
#   open      capture runs again
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo {}

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
  [PreserveSig] int OpenPropertyStore(int access, out IntPtr store);
  [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  [PreserveSig] int GetState(out int state);
}

[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient {
  [PreserveSig] int Initialize(int share, int flags, long bufDur, long period, IntPtr fmt, IntPtr session);
  [PreserveSig] int GetBufferSize(out uint n);
  [PreserveSig] int GetStreamLatency(out long l);
  [PreserveSig] int GetCurrentPadding(out uint p);
  [PreserveSig] int IsFormatSupported(int m, IntPtr f, out IntPtr c);
  [PreserveSig] int GetMixFormat(out IntPtr f);
  [PreserveSig] int GetDevicePeriod(out long d, out long m);
  [PreserveSig] int Start();
  [PreserveSig] int Stop();
  [PreserveSig] int Reset();
  [PreserveSig] int SetEventHandle(IntPtr h);
  [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
}

[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient {
  [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out long pos, out long qpc);
  [PreserveSig] int ReleaseBuffer(uint frames);
  [PreserveSig] int GetNextPacketSize(out uint n);
}

public static class Loopback {
  const int PollMs = 500;
  static readonly Stream Samples = Console.OpenStandardOutput();
  static readonly Stream Words = Console.OpenStandardError();
  static bool closed = false;

  static void Check(int hr, string what) { if (hr < 0) throw new Exception(what + " 0x" + hr.ToString("X8")); }

  static void Say(string word) {
    byte[] line = System.Text.Encoding.ASCII.GetBytes(word + "\n");
    Words.Write(line, 0, line.Length); Words.Flush();
  }

  static void SetClosed(bool now) {
    if (now == closed) return;
    closed = now;
    Say(now ? "closed" : "open");
  }

  static void Free(object o) { if (o != null) Marshal.ReleaseComObject(o); }

  // One output's capture, from its start until it is closed.
  sealed class Capture {
    IAudioClient client; IAudioCaptureClient cap; IntPtr fmt;
    int ch, bits; bool isFloat;
    double step, pos, acc; int accN; // step is source frames per output sample; pos is into the next packet
    readonly MemoryStream outBuf = new MemoryStream();

    public Capture(IMMDevice dev) {
      try {
        Guid iidClient = typeof(IAudioClient).GUID; object o;
        Check(dev.Activate(ref iidClient, 23, IntPtr.Zero, out o), "activate"); // CLSCTX_ALL
        client = (IAudioClient)o;
        Check(client.GetMixFormat(out fmt), "format");
        int tag = Marshal.ReadInt16(fmt, 0);
        ch = Marshal.ReadInt16(fmt, 2); step = Marshal.ReadInt32(fmt, 4) / 16000.0; bits = Marshal.ReadInt16(fmt, 14);
        isFloat = tag == 3 || (tag == -2 && Marshal.ReadInt32(fmt, 24) == 3); // WAVE_FORMAT_IEEE_FLOAT, or EXTENSIBLE with its subformat
        if (!(isFloat && bits == 32) && bits != 16) throw new Exception("mix format " + tag + "/" + bits);
        Check(client.Initialize(0, 0x00020000, 2000000, 0, fmt, IntPtr.Zero), "init"); // shared, LOOPBACK, 200 ms
        Guid iidCap = typeof(IAudioCaptureClient).GUID;
        Check(client.GetService(ref iidCap, out o), "service");
        cap = (IAudioCaptureClient)o;
        Check(client.Start(), "start");
      } catch { Close(); throw; }
    }

    // The next packet at 16 kHz, or null when none is waiting.
    public MemoryStream Next() {
      uint size; Check(cap.GetNextPacketSize(out size), "packet");
      if (size == 0) return null;
      IntPtr data; uint frames, flags; long p, q;
      Check(cap.GetBuffer(out data, out frames, out flags, out p, out q), "buffer");
      bool silent = (flags & 2) != 0;
      outBuf.SetLength(0);
      for (int i = 0; i < frames; i++) {
        double m = 0;
        if (!silent) {
          for (int c = 0; c < ch; c++) {
            int off = (i * ch + c) * (bits / 8);
            m += isFloat ? BitConverter.ToSingle(BitConverter.GetBytes(Marshal.ReadInt32(data, off)), 0) : Marshal.ReadInt16(data, off) / 32768.0;
          }
          m /= ch;
        }
        acc += m; accN++; pos += 1;
        if (pos >= step) { // box filter over the source frames of one output sample
          pos -= step;
          int s = (int)Math.Round(acc / accN * 32767);
          if (s > 32767) s = 32767; if (s < -32768) s = -32768;
          outBuf.WriteByte((byte)(s & 0xff)); outBuf.WriteByte((byte)((s >> 8) & 0xff));
          acc = 0; accN = 0;
        }
      }
      Check(cap.ReleaseBuffer(frames), "release");
      return outBuf;
    }

    public void Close() {
      if (client != null) client.Stop();
      Free(cap); cap = null;
      Free(client); client = null;
      if (fmt != IntPtr.Zero) Marshal.FreeCoTaskMem(fmt);
      fmt = IntPtr.Zero;
    }
  }

  // The default output and its id; both null when there is none.
  static IMMDevice Default(IMMDeviceEnumerator en, out string id) {
    IMMDevice dev; id = null;
    if (en.GetDefaultAudioEndpoint(0, 0, out dev) < 0 || dev == null) return null; // eRender, eConsole
    if (dev.GetId(out id) >= 0) return dev;
    Free(dev); id = null;
    return null;
  }

  static bool Gone(IMMDevice dev) {
    int state;
    return dev.GetState(out state) < 0 || state != 1; // DEVICE_STATE_ACTIVE
  }

  public static void Run() {
    var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
    string id; IMMDevice dev = Default(en, out id);
    IMMDevice before = null; // the output left last, until it is reported lost
    Capture capture = null;
    bool magic = false;
    int polled = unchecked(Environment.TickCount - PollMs);
    while (true) {
      if (unchecked(Environment.TickCount - polled) >= PollMs) {
        polled = Environment.TickCount;
        string foundId; IMMDevice found = Default(en, out foundId);
        if (foundId == id) Free(found);
        else {
          Free(before);
          before = dev; dev = found; id = foundId;
          Say("changed");
          if (capture != null) { capture.Close(); capture = null; }
        }
        if (before != null && Gone(before)) { Free(before); before = null; Say("lost"); }
        if (capture == null && dev != null) {
          try { capture = new Capture(dev); } catch (Exception) { } // tried again at the next poll
          if (capture != null && !magic) { Samples.Write(new byte[] { 76, 66, 75, 49 }, 0, 4); Samples.Flush(); magic = true; } // LBK1
        }
        SetClosed(capture == null);
      }
      MemoryStream packet = null;
      if (capture != null) {
        // A format change or a lost output ends this capture, not the script.
        try { packet = capture.Next(); } catch (Exception) { capture.Close(); capture = null; SetClosed(true); }
      }
      if (packet == null) { Thread.Sleep(5); continue; }
      if (packet.Length > 0) { Samples.Write(packet.GetBuffer(), 0, (int)packet.Length); Samples.Flush(); }
    }
  }
}
'@
[Loopback]::Run()
