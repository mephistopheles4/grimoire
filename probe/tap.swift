// Throwaway probe (GRIM-102): can a bare command-line program tap what plays, and does it get samples?
// The tap is UNMUTED here, so it never changes what plays.
import CoreAudio
import Foundation
if #available(macOS 14.2, *) {
  let d = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
  d.isPrivate = true
  d.muteBehavior = .unmuted
  var tap = AudioObjectID(0)
  print("create tap:", AudioHardwareCreateProcessTap(d, &tap))
  let desc: [String: Any] = [
    kAudioAggregateDeviceNameKey: "probe", kAudioAggregateDeviceUIDKey: UUID().uuidString, kAudioAggregateDeviceIsPrivateKey: true,
    kAudioAggregateDeviceMainSubDeviceKey: "BlackHole2ch_UID", kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: "BlackHole2ch_UID"]],
    kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: d.uuid.uuidString]], kAudioAggregateDeviceTapAutoStartKey: true,
  ]
  var agg = AudioObjectID(0)
  print("create aggregate:", AudioHardwareCreateAggregateDevice(desc as CFDictionary, &agg))
  var calls = 0
  var peak: Float = 0
  var proc: AudioDeviceIOProcID?
  let s = AudioDeviceCreateIOProcIDWithBlock(&proc, agg, nil) { _, input, _, _, _ in
    calls += 1
    for b in UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)) {
      guard let p = b.mData?.assumingMemoryBound(to: Float.self) else { continue }
      for i in 0..<Int(b.mDataByteSize) / 4 { peak = max(peak, abs(p[i])) }
    }
  }
  print("create ioproc:", s, "start:", AudioDeviceStart(agg, proc))
  Thread.sleep(forTimeInterval: 3)
  print("callbacks", calls, "peak", peak, calls > 0 && peak == 0 ? "(silence: no permission)" : "")
  AudioDeviceStop(agg, proc)
  AudioHardwareDestroyAggregateDevice(agg)
  AudioHardwareDestroyProcessTap(tap)
} else { print("macOS is older than 14.2") }
