// Throwaway probe (GRIM-102): Apple's voice processing as a duck, with the level as argument (none, min, max).
import AVFoundation
let level = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "min"
print("mic permission:", AVCaptureDevice.authorizationStatus(for: .audio).rawValue)
let e = AVAudioEngine()
do {
  try e.inputNode.setVoiceProcessingEnabled(true)
  if #available(macOS 14.0, *) {
    let l: AVAudioVoiceProcessingOtherAudioDuckingConfiguration.Level = level == "max" ? .max : .min
    if level != "none" { e.inputNode.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: l) }
  }
  let f = e.inputNode.outputFormat(forBus: 0)
  print("input format", f)
  e.inputNode.installTap(onBus: 0, bufferSize: 1024, format: f) { _, _ in }
  _ = e.mainMixerNode
  e.prepare()
  try e.start()
  print("voice processing runs, ducking", level)
} catch { print("voice processing failed:", error); exit(1) }
fflush(stdout)
Thread.sleep(forTimeInterval: 8)
