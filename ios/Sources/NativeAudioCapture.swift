import AVFoundation
import Foundation

private struct BiquadFilter {
    private let b0: Double
    private let b1: Double
    private let b2: Double
    private let a1: Double
    private let a2: Double
    private var z1: Double = 0
    private var z2: Double = 0

    static func highPass(cutoff: Double, q: Double, sampleRate: Double) -> BiquadFilter {
        let fc = min(cutoff, sampleRate * 0.42)
        let w0 = 2.0 * Double.pi * fc / sampleRate
        let cosW = cos(w0)
        let sinW = sin(w0)
        let alpha = sinW / (2.0 * q)
        let a0 = 1.0 + alpha
        return BiquadFilter(
            b0: ((1.0 + cosW) * 0.5) / a0,
            b1: -(1.0 + cosW) / a0,
            b2: ((1.0 + cosW) * 0.5) / a0,
            a1: (-2.0 * cosW) / a0,
            a2: (1.0 - alpha) / a0
        )
    }

    static func lowPass(cutoff: Double, q: Double, sampleRate: Double) -> BiquadFilter {
        let fc = min(cutoff, sampleRate * 0.42)
        let w0 = 2.0 * Double.pi * fc / sampleRate
        let cosW = cos(w0)
        let sinW = sin(w0)
        let alpha = sinW / (2.0 * q)
        let a0 = 1.0 + alpha
        return BiquadFilter(
            b0: ((1.0 - cosW) * 0.5) / a0,
            b1: (1.0 - cosW) / a0,
            b2: ((1.0 - cosW) * 0.5) / a0,
            a1: (-2.0 * cosW) / a0,
            a2: (1.0 - alpha) / a0
        )
    }

    mutating func process(_ x: Double) -> Double {
        let y = b0 * x + z1
        z1 = b1 * x - a1 * y + z2
        z2 = b2 * x - a2 * y
        if abs(z1) < 1e-15 { z1 = 0 }
        if abs(z2) < 1e-15 { z2 = 0 }
        return y
    }
}

/// Real-time iOS / iPadOS AVAudioEngine acoustic telemetry capture (no recording/storage).
final class NativeAudioCapture {
    struct TelemetryPacket {
        let dbfs: Double
        let instantDbfs: Double
        let peakDbfs: Double
        let bands: [Double]
        let wave: [Double]
        let pitchHz: Double
        let centroidHz: Double
        let flatness: Double
        let zcr: Double
    }

    var onSample: ((TelemetryPacket) -> Void)?

    private var engine: AVAudioEngine?
    private let dspQueue = DispatchQueue(label: "com.bluehole.aquarium.ios.dsp")
    private let bandFrequencies: [Double] = (0..<20).map { idx in
        120.0 * pow(3600.0 / 120.0, Double(idx) / 19.0)
    }

    private var hpf1 = BiquadFilter.highPass(cutoff: 140.0, q: 0.707, sampleRate: 48000)
    private var hpf2 = BiquadFilter.highPass(cutoff: 310.0, q: 0.65, sampleRate: 48000)
    private var lpf = BiquadFilter.lowPass(cutoff: 7500.0, q: 0.707, sampleRate: 48000)
    private var filterSampleRate: Double = 0

    private var fastEmaEnergy: Double = 1e-8
    private var windowEnergySum: Double = 0
    private var windowFrameCount: Int = 0
    private var windowPeak: Double = 0
    private var lastEmitTime: CFAbsoluteTime = 0
    private var recentMono = [Double](repeating: 0, count: 1024)
    private var recentCursor = 0

    private var activeDeviceName: String = "iPad 内置麦克风"
    private var activeSampleRate: Double = 48000
    private var frameBatchCount: Int = 0
    private var lastRawDbfs: Double = -90

    func currentPermissionStatus() -> String {
        if #available(iOS 17.0, *) {
            switch AVAudioApplication.shared.recordPermission {
            case .granted: return "authorized"
            case .undetermined: return "notDetermined"
            case .denied: return "denied"
            @unknown default: return "denied"
            }
        } else {
            switch AVAudioSession.sharedInstance().recordPermission {
            case .granted: return "authorized"
            case .undetermined: return "notDetermined"
            case .denied: return "denied"
            @unknown default: return "denied"
            }
        }
    }

    func debugInfo() -> [String: Any] {
        return [
            "permission": currentPermissionStatus(),
            "running": engine?.isRunning ?? false,
            "device": activeDeviceName,
            "sampleRate": activeSampleRate,
            "frames": frameBatchCount,
            "rawDbfs": lastRawDbfs,
        ]
    }

    func listInputDevices() -> [[String: String]] {
        let session = AVAudioSession.sharedInstance()
        let inputs = session.availableInputs ?? []
        if inputs.isEmpty {
            return [["deviceId": "default", "label": "内置麦克风"]]
        }
        return inputs.map { port in
            ["deviceId": port.uid, "label": port.portName]
        }
    }

    func requestAndStart(deviceId: String?, completion: @escaping (Bool, String?) -> Void) {
        let status = currentPermissionStatus()
        if status == "authorized" {
            let err = startEngine(deviceId: deviceId)
            completion(err == nil, err)
            return
        }
        if status == "denied" {
            completion(false, "请在 iPad/iPhone「设置 → 隐私与安全性 → 麦克风」中允许「蓝洞水族馆」使用麦克风，或切换至「专注模式」。")
            return
        }

        let handleGrant: (Bool) -> Void = { [weak self] granted in
            DispatchQueue.main.async {
                guard granted else {
                    completion(false, "您拒绝了麦克风授权，可在系统设置中开启「安静模式」，或直接切换至「专注模式」。")
                    return
                }
                let err = self?.startEngine(deviceId: deviceId)
                completion(err == nil, err)
            }
        }

        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission(completionHandler: handleGrant)
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission(handleGrant)
        }
    }

    func stop() {
        if let eng = engine {
            eng.inputNode.removeTap(onBus: 0)
            eng.stop()
            engine = nil
        }
    }

    private func startEngine(deviceId: String?) -> String? {
        stop()
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(
                .playAndRecord,
                mode: .measurement,
                options: [.defaultToSpeaker, .allowBluetoothHFP, .mixWithOthers]
            )
            if let uid = deviceId, !uid.isEmpty, let inputs = session.availableInputs,
               let target = inputs.first(where: { $0.uid == uid }) {
                try? session.setPreferredInput(target)
            }
            try session.setActive(true)

            let eng = AVAudioEngine()
            let inputNode = eng.inputNode
            let format = inputNode.outputFormat(forBus: 0)
            guard format.sampleRate > 0 && format.channelCount > 0 else {
                return "未检测到可用麦克风输入通道（可使用「专注模式」进行纯专注计时）。"
            }

            activeDeviceName = session.currentRoute.inputs.first?.portName ?? "内置麦克风"
            activeSampleRate = format.sampleRate
            filterSampleRate = 0
            fastEmaEnergy = 1e-8
            windowEnergySum = 0
            windowFrameCount = 0
            windowPeak = 0
            recentMono = [Double](repeating: 0, count: 1024)
            recentCursor = 0
            lastEmitTime = CFAbsoluteTimeGetCurrent()
            frameBatchCount = 0

            inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
                guard let self = self, let channelData = buffer.floatChannelData else { return }
                let count = Int(buffer.frameLength)
                guard count > 0 else { return }
                let ptr = channelData[0]
                let samples = Array(UnsafeBufferPointer(start: ptr, count: count))
                let sr = buffer.format.sampleRate
                self.dspQueue.async {
                    self.processBuffer(samples: samples, sampleRate: sr)
                }
            }

            eng.prepare()
            try eng.start()
            self.engine = eng
            return nil
        } catch {
            return "无法启动 iOS 音频监测：\(error.localizedDescription)"
        }
    }

    private func processBuffer(samples: [Float], sampleRate: Double) {
        if abs(filterSampleRate - sampleRate) > 1.0 {
            filterSampleRate = sampleRate
            activeSampleRate = sampleRate
            hpf1 = BiquadFilter.highPass(cutoff: 140.0, q: 0.707, sampleRate: sampleRate)
            hpf2 = BiquadFilter.highPass(cutoff: 310.0, q: 0.65, sampleRate: sampleRate)
            lpf = BiquadFilter.lowPass(cutoff: 7500.0, q: 0.707, sampleRate: sampleRate)
        }

        for raw in samples {
            let x = Double(raw)
            let filtered = lpf.process(hpf2.process(hpf1.process(x)))
            let absVal = abs(filtered)
            if absVal > windowPeak { windowPeak = absVal }
            windowEnergySum += filtered * filtered
            windowFrameCount += 1

            recentMono[recentCursor] = filtered
            recentCursor = (recentCursor + 1) % recentMono.count
        }
        frameBatchCount += 1

        let now = CFAbsoluteTimeGetCurrent()
        guard now - lastEmitTime >= 0.042, windowFrameCount > 0 else { return }
        lastEmitTime = now

        let meanSq = windowEnergySum / Double(windowFrameCount)
        let alpha = meanSq > fastEmaEnergy ? 0.55 : 0.25
        fastEmaEnergy = fastEmaEnergy * (1.0 - alpha) + meanSq * alpha

        let instantDbfs = max(-100.0, 10.0 * log10(max(meanSq, 1e-12)))
        let smoothedDbfs = max(-100.0, 10.0 * log10(max(fastEmaEnergy, 1e-12)))
        let peakDbfs = max(-100.0, 20.0 * log10(max(windowPeak, 1e-6)))
        lastRawDbfs = instantDbfs

        windowEnergySum = 0
        windowFrameCount = 0
        windowPeak = 0

        // Reconstruct ordered 512-sample analysis window
        let n = 512
        var ordered = [Double](repeating: 0, count: n)
        let start = (recentCursor - n + recentMono.count) % recentMono.count
        for i in 0..<n {
            ordered[i] = recentMono[(start + i) % recentMono.count]
        }

        // 20-band Goertzel spectrum + spectral centroid/flatness
        var bands = [Double](repeating: 0, count: bandFrequencies.count)
        var magSum = 0.0
        var weightedFreq = 0.0
        var logSum = 0.0
        for (idx, freq) in bandFrequencies.enumerated() {
            let omega = 2.0 * Double.pi * freq / sampleRate
            let coeff = 2.0 * cos(omega)
            var s1 = 0.0
            var s2 = 0.0
            for i in 0..<n {
                let s0 = ordered[i] + coeff * s1 - s2
                s2 = s1
                s1 = s0
            }
            let power = max(1e-14, s1 * s1 + s2 * s2 - coeff * s1 * s2)
            let mag = sqrt(power) / Double(n)
            let bandDb = 20.0 * log10(max(mag, 1e-6))
            bands[idx] = min(1.0, max(0.0, (bandDb + 78.0) / 56.0))
            magSum += mag
            weightedFreq += mag * freq
            logSum += log(max(mag, 1e-9))
        }

        let centroidHz = magSum > 1e-9 ? weightedFreq / magSum : 0
        let geomMean = exp(logSum / Double(bandFrequencies.count))
        let arithMean = max(1e-9, magSum / Double(bandFrequencies.count))
        let flatness = min(1.0, max(0.0, geomMean / arithMean))

        // Zero-crossing rate & 64-point oscilloscope wave
        var zc = 0
        for i in 1..<n {
            if (ordered[i - 1] >= 0 && ordered[i] < 0) || (ordered[i - 1] < 0 && ordered[i] >= 0) {
                zc += 1
            }
        }
        let zcr = Double(zc) / Double(n)
        var wave = [Double](repeating: 0, count: 64)
        let strideStep = max(1, n / 64)
        for i in 0..<64 {
            wave[i] = max(-1.0, min(1.0, ordered[i * strideStep] * 8.0))
        }

        let packet = TelemetryPacket(
            dbfs: smoothedDbfs,
            instantDbfs: instantDbfs,
            peakDbfs: peakDbfs,
            bands: bands,
            wave: wave,
            pitchHz: 0,
            centroidHz: centroidHz,
            flatness: flatness,
            zcr: zcr
        )
        onSample?(packet)
    }
}
