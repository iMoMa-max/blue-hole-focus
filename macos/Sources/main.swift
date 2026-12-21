import AVFoundation
import Cocoa
import CoreAudio
import CoreMedia
import Darwin
import WebKit

private func writeQuietGuardLog(_ message: String) {
    let logDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs")
    let logURL = logDir.appendingPathComponent("QuietGuard.log")
    let line = "[\(ISO8601DateFormatter().string(from: Date()))] \(message)\n"
    guard let data = line.data(using: .utf8) else { return }
    try? FileManager.default.createDirectory(at: logDir, withIntermediateDirectories: true)
    if let handle = try? FileHandle(forWritingTo: logURL) {
        handle.seekToEndOfFile()
        handle.write(data)
        handle.closeFile()
    } else {
        try? data.write(to: logURL)
    }
}

// MARK: - Embedded Loopback HTTP Server

final class LocalHTTPServer {
    private var listenSocket: Int32 = -1
    private let rootURL: URL
    private let queue = DispatchQueue(label: "com.quietguard.http", attributes: .concurrent)
    private var running = false
    private(set) var port: UInt16 = 0

    init(rootURL: URL) {
        self.rootURL = rootURL
    }

    func start(preferredPorts: [UInt16] = Array(41760...41775)) -> Bool {
        for candidate in preferredPorts {
            if tryBind(port: candidate) {
                self.port = candidate
                self.running = true
                acceptLoop()
                return true
            }
        }
        return false
    }

    func stop() {
        running = false
        if listenSocket >= 0 {
            Darwin.close(listenSocket)
            listenSocket = -1
        }
    }

    private func tryBind(port: UInt16) -> Bool {
        let sock = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        guard sock >= 0 else { return false }

        var reuse: Int32 = 1
        setsockopt(sock, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout<Int32>.size))

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))

        let bindResult = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(sock, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }

        if bindResult != 0 || Darwin.listen(sock, 32) != 0 {
            Darwin.close(sock)
            return false
        }

        listenSocket = sock
        return true
    }

    private func acceptLoop() {
        queue.async { [weak self] in
            while let self = self, self.running, self.listenSocket >= 0 {
                var clientAddr = sockaddr_in()
                var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
                let clientSock = withUnsafeMutablePointer(to: &clientAddr) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                        Darwin.accept(self.listenSocket, $0, &addrLen)
                    }
                }
                if clientSock < 0 {
                    if !self.running { break }
                    continue
                }
                self.queue.async {
                    self.handleClient(clientSock)
                }
            }
        }
    }

    private func handleClient(_ clientSock: Int32) {
        defer { Darwin.close(clientSock) }

        var buffer = [UInt8](repeating: 0, count: 4096)
        let bytesRead = Darwin.recv(clientSock, &buffer, buffer.count, 0)
        guard bytesRead > 0 else { return }

        let requestText = String(decoding: buffer[0..<bytesRead], as: UTF8.self)
        let firstLine = requestText.split(separator: "\r\n", maxSplits: 1).first ?? ""
        let parts = firstLine.split(separator: " ")
        guard parts.count >= 2 else { return }

        let rawPath = String(parts[1]).split(separator: "?", maxSplits: 1).first.map(String.init) ?? "/"
        let cleanRel = rawPath == "/" ? "index.html" : String(rawPath.dropFirst())
        let decodedRel = cleanRel.removingPercentEncoding ?? cleanRel

        if decodedRel.contains("..") {
            sendResponse(clientSock, status: "403 Forbidden", mime: "text/plain", body: Data("Forbidden".utf8))
            return
        }

        let targetURL = rootURL.appendingPathComponent(decodedRel)
        let fallbackURL = rootURL.appendingPathComponent("index.html")
        let fileURL = FileManager.default.fileExists(atPath: targetURL.path) ? targetURL : fallbackURL

        guard let data = try? Data(contentsOf: fileURL) else {
            sendResponse(clientSock, status: "404 Not Found", mime: "text/plain", body: Data("Not Found".utf8))
            return
        }

        let mime = mimeType(for: fileURL.pathExtension.lowercased())
        sendResponse(clientSock, status: "200 OK", mime: mime, body: data)
    }

    private func sendResponse(_ sock: Int32, status: String, mime: String, body: Data) {
        let header = "HTTP/1.1 \(status)\r\nContent-Type: \(mime)\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        var payload = Data(header.utf8)
        payload.append(body)

        payload.withUnsafeBytes { rawPtr in
            guard let base = rawPtr.baseAddress else { return }
            var sent = 0
            while sent < payload.count {
                let n = Darwin.send(sock, base.advanced(by: sent), payload.count - sent, 0)
                if n <= 0 { break }
                sent += n
            }
        }
    }

    private func mimeType(for ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "webp": return "image/webp"
        case "json": return "application/json; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}

// MARK: - Native CoreAudio / AVAudioEngine Capture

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

final class NativeAudioCapture: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate {
    private var session: AVCaptureSession?
    private let captureQueue = DispatchQueue(label: "com.quietguard.audio.capture")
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
    private var lastLogTime: CFAbsoluteTime = 0
    private var recentMono = [Double](repeating: 0, count: 1024)
    private var recentCursor = 0

    private var activeDeviceName: String = "未连接"
    private var activeSampleRate: Double = 0
    private var frameBatchCount: Int = 0
    private var lastRawDbfs: Double = -90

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

    func currentPermissionStatus() -> String {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: return "authorized"
        case .notDetermined: return "notDetermined"
        case .denied, .restricted: return "denied"
        @unknown default: return "denied"
        }
    }

    func debugInfo() -> [String: Any] {
        return [
            "permission": currentPermissionStatus(),
            "running": session?.isRunning ?? false,
            "device": activeDeviceName,
            "sampleRate": activeSampleRate,
            "frames": frameBatchCount,
            "rawDbfs": lastRawDbfs,
        ]
    }

    func listInputDevices() -> [[String: String]] {
        let discovery: AVCaptureDevice.DiscoverySession
        if #available(macOS 14.0, *) {
            discovery = AVCaptureDevice.DiscoverySession(
                deviceTypes: [.microphone, .external],
                mediaType: .audio,
                position: .unspecified
            )
        } else {
            discovery = AVCaptureDevice.DiscoverySession(
                deviceTypes: [.builtInMicrophone, .externalUnknown],
                mediaType: .audio,
                position: .unspecified
            )
        }
        return discovery.devices.map { dev in
            ["deviceId": dev.uniqueID, "label": dev.localizedName]
        }
    }

    func requestAndStart(deviceId: String?, completion: @escaping (Bool, String?) -> Void) {
        let status = AVCaptureDevice.authorizationStatus(for: .audio)
        writeQuietGuardLog("requestAndStart called, status=\(currentPermissionStatus()), deviceId=\(deviceId ?? "<default>")")
        switch status {
        case .authorized:
            let err = startCaptureSession(deviceId: deviceId)
            completion(err == nil, err)
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
                DispatchQueue.main.async {
                    writeQuietGuardLog("requestAccess result granted=\(granted)")
                    guard granted else {
                        completion(false, "您拒绝了麦克风授权。如需开启，请前往「系统设置 → 隐私与安全性 → 麦克风」允许「静守」。")
                        return
                    }
                    let err = self?.startCaptureSession(deviceId: deviceId)
                    completion(err == nil, err)
                }
            }
        case .denied, .restricted:
            completion(false, "系统麦克风权限未开启：请在「系统设置 → 隐私与安全性 → 麦克风」中勾选「静守」后重试。")
        @unknown default:
            completion(false, "无法获取系统麦克风权限。")
        }
    }

    func stop() {
        if let session = session {
            if session.isRunning {
                session.stopRunning()
            }
            self.session = nil
        }
    }

    private func startCaptureSession(deviceId: String?) -> String? {
        stop()

        let targetDevice: AVCaptureDevice?
        if let deviceId = deviceId, !deviceId.isEmpty {
            targetDevice = AVCaptureDevice(uniqueID: deviceId) ?? AVCaptureDevice.default(for: .audio)
        } else {
            targetDevice = AVCaptureDevice.default(for: .audio)
        }

        guard let device = targetDevice else {
            writeQuietGuardLog("startCaptureSession failed: no audio device")
            return "未检测到可用麦克风设备，请检查系统音频输入设置。"
        }

        let session = AVCaptureSession()
        do {
            let input = try AVCaptureDeviceInput(device: device)
            let output = AVCaptureAudioDataOutput()
            output.audioSettings = [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVLinearPCMBitDepthKey: 32,
                AVLinearPCMIsFloatKey: true,
                AVLinearPCMIsBigEndianKey: false,
                AVLinearPCMIsNonInterleaved: false
            ]
            output.setSampleBufferDelegate(self, queue: captureQueue)

            session.beginConfiguration()
            guard session.canAddInput(input) else {
                session.commitConfiguration()
                return "无法添加麦克风输入设备：\(device.localizedName)"
            }
            session.addInput(input)

            guard session.canAddOutput(output) else {
                session.commitConfiguration()
                return "无法配置麦克风音频输出通道。"
            }
            session.addOutput(output)
            session.commitConfiguration()

            filterSampleRate = 0
            fastEmaEnergy = 1e-8
            windowEnergySum = 0
            windowFrameCount = 0
            windowPeak = 0
            recentMono = [Double](repeating: 0, count: 1024)
            recentCursor = 0
            lastEmitTime = CFAbsoluteTimeGetCurrent()
            lastLogTime = 0
            frameBatchCount = 0
            activeDeviceName = device.localizedName

            session.startRunning()
            self.session = session
            writeQuietGuardLog("AVCaptureSession started on device=\(device.localizedName) isRunning=\(session.isRunning)")
            return nil
        } catch {
            writeQuietGuardLog("startCaptureSession error: \(error.localizedDescription)")
            return "无法启动麦克风采集：\(error.localizedDescription)"
        }
    }

    func captureOutput(
        _ output: AVCaptureOutput,
        didOutput sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        guard let formatDesc = CMSampleBufferGetFormatDescription(sampleBuffer),
              let asbdPtr = CMAudioFormatDescriptionGetStreamBasicDescription(formatDesc) else {
            return
        }
        let asbd = asbdPtr.pointee
        let sampleRate = asbd.mSampleRate > 0 ? asbd.mSampleRate : 48000
        let channels = max(1, Int(asbd.mChannelsPerFrame))
        let isFloat = (asbd.mFormatFlags & kAudioFormatFlagIsFloat) != 0
        let isNonInterleaved = (asbd.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0
        let bits = Int(asbd.mBitsPerChannel)

        if abs(filterSampleRate - sampleRate) > 1.0 {
            filterSampleRate = sampleRate
            activeSampleRate = sampleRate
            hpf1 = BiquadFilter.highPass(cutoff: 140.0, q: 0.707, sampleRate: sampleRate)
            hpf2 = BiquadFilter.highPass(cutoff: 310.0, q: 0.65, sampleRate: sampleRate)
            lpf = BiquadFilter.lowPass(cutoff: 7500.0, q: 0.707, sampleRate: sampleRate)
            writeQuietGuardLog("Audio format sr=\(sampleRate) ch=\(channels) float=\(isFloat) bits=\(bits) nonInterleaved=\(isNonInterleaved)")
        }

        var blockBuffer: CMBlockBuffer?
        var bufferListSizeNeeded = 0
        let sizeStatus = CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
            sampleBuffer,
            bufferListSizeNeededOut: &bufferListSizeNeeded,
            bufferListOut: nil,
            bufferListSize: 0,
            blockBufferAllocator: nil,
            blockBufferMemoryAllocator: nil,
            flags: 0,
            blockBufferOut: &blockBuffer
        )
        guard sizeStatus == noErr || sizeStatus == kCMSampleBufferError_BufferHasNoSampleSizes,
              bufferListSizeNeeded > 0 else {
            return
        }

        let rawListMem = UnsafeMutableRawPointer.allocate(
            byteCount: bufferListSizeNeeded,
            alignment: MemoryLayout<AudioBufferList>.alignment
        )
        defer { rawListMem.deallocate() }
        let ablPtr = rawListMem.assumingMemoryBound(to: AudioBufferList.self)

        let listStatus = CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
            sampleBuffer,
            bufferListSizeNeededOut: nil,
            bufferListOut: ablPtr,
            bufferListSize: bufferListSizeNeeded,
            blockBufferAllocator: nil,
            blockBufferMemoryAllocator: nil,
            flags: kCMSampleBufferFlag_AudioBufferList_Assure16ByteAlignment,
            blockBufferOut: &blockBuffer
        )
        guard listStatus == noErr else { return }

        let audioBuffers = UnsafeMutableAudioBufferListPointer(ablPtr)
        guard !audioBuffers.isEmpty, let firstData = audioBuffers[0].mData else { return }

        let frameLength = Int(CMSampleBufferGetNumSamples(sampleBuffer))
        guard frameLength > 0 else { return }

        var bufferEnergySum = 0.0
        for i in 0..<frameLength {
            var mono = 0.0
            if isNonInterleaved {
                let bufCount = min(channels, audioBuffers.count)
                for ch in 0..<bufCount {
                    if let chPtr = audioBuffers[ch].mData {
                        mono += readSample(ptr: chPtr, index: i, isFloat: isFloat, bits: bits)
                    }
                }
                mono /= Double(max(1, bufCount))
            } else {
                for ch in 0..<channels {
                    mono += readSample(ptr: firstData, index: i * channels + ch, isFloat: isFloat, bits: bits)
                }
                mono /= Double(channels)
            }

            let filtered = lpf.process(hpf2.process(hpf1.process(mono)))
            bufferEnergySum += filtered * filtered
            let absVal = abs(filtered)
            if absVal > windowPeak {
                windowPeak = absVal
            }

            recentMono[recentCursor] = filtered
            recentCursor = (recentCursor + 1) % recentMono.count
        }

        let bufferMeanSq = bufferEnergySum / Double(frameLength)
        windowEnergySum += bufferEnergySum
        windowFrameCount += frameLength
        let dtBuffer = Double(frameLength) / sampleRate
        let alpha = 1.0 - exp(-dtBuffer / 0.125)
        fastEmaEnergy = fastEmaEnergy + alpha * (bufferMeanSq - fastEmaEnergy)
        frameBatchCount += 1

        let now = CFAbsoluteTimeGetCurrent()
        guard now - lastEmitTime >= 0.05 else { return }
        lastEmitTime = now

        let windowMeanSq = windowEnergySum / Double(max(1, windowFrameCount))
        let instantDbfs = 10.0 * log10(max(windowMeanSq, 1e-10))
        let dbfs = 10.0 * log10(max(fastEmaEnergy, 1e-10))
        let peakDbfs = 20.0 * log10(max(windowPeak, 1e-5))
        lastRawDbfs = instantDbfs
        windowEnergySum = 0
        windowFrameCount = 0
        windowPeak = 0

        if frameBatchCount <= 3 || now - lastLogTime >= 5.0 {
            lastLogTime = now
            writeQuietGuardLog(String(format: "emit batch=%d dbfs=%.2f instant=%.2f peak=%.2f", frameBatchCount, dbfs, instantDbfs, peakDbfs))
        }

        var weightedFreq = 0.0
        var totalMag = 0.0
        var totalPower = 0.0
        var logPowerSum = 0.0
        let n = recentMono.count
        var ordered = [Double](repeating: 0.0, count: n)
        for offset in 0..<n {
            ordered[offset] = recentMono[(recentCursor + offset) % n]
        }

        var bands = [Double](repeating: 0.04, count: bandFrequencies.count)
        for (idx, freq) in bandFrequencies.enumerated() {
            let omega = 2.0 * Double.pi * freq / sampleRate
            let coeff = 2.0 * cos(omega)
            var q1 = 0.0
            var q2 = 0.0
            for offset in 0..<n {
                let sample = ordered[offset]
                let q0 = sample + coeff * q1 - q2
                q2 = q1
                q1 = q0
            }
            let magSq = max(0.0, q1 * q1 + q2 * q2 - q1 * q2 * coeff)
            let mag = sqrt(magSq) / Double(max(1, n / 2))
            let bandDb = 20.0 * log10(max(mag, 1e-5))
            let normBand = min(1.0, max(0.03, (bandDb + 82.0) / 48.0))
            let power = max(1e-8, normBand * normBand)
            bands[idx] = normBand
            weightedFreq += freq * normBand
            totalMag += normBand
            totalPower += power
            logPowerSum += log(power)
        }

        let centroidHz = totalMag > 0 ? weightedFreq / totalMag : 0.0
        let geomMeanPower = exp(logPowerSum / Double(max(1, bandFrequencies.count)))
        let arithMeanPower = totalPower / Double(max(1, bandFrequencies.count))
        let flatness = arithMeanPower > 0 ? min(1.0, max(0.0, geomMeanPower / arithMeanPower)) : 0.5

        // Zero-crossing rate + rising-edge triggered 64-pt oscilloscope waveform
        var zcCount = 0
        var triggerIdx = 0
        var maxAbs = 1e-4
        let searchLimit = min(n - 260, n / 2)
        for i in 0..<n {
            let v = ordered[i]
            let av = abs(v)
            if av > maxAbs { maxAbs = av }
            if i > 0 {
                let prev = ordered[i - 1]
                if (prev < 0 && v >= 0) || (prev >= 0 && v < 0) {
                    zcCount += 1
                    if triggerIdx == 0 && i < searchLimit && prev < 0 && v >= 0 {
                        triggerIdx = i
                    }
                }
            }
        }
        let zcr = min(1.0, max(0.0, Double(zcCount) / Double(max(1, n))))
        let normScale = 1.0 / max(0.012, maxAbs * 1.12)
        var wave = [Double](repeating: 0.0, count: 64)
        for i in 0..<64 {
            let idx = min(n - 1, triggerIdx + i * 4)
            wave[i] = min(1.0, max(-1.0, ordered[idx] * normScale))
        }

        // Autocorrelation pitch estimation (95 Hz - 1800 Hz) with parabolic refinement
        var pitchHz = 0.0
        if instantDbfs > -70.0 && sampleRate >= 8000 {
            let decimate = 2
            let effSr = sampleRate / Double(decimate)
            let minLag = max(8, Int(effSr / 1800.0))
            let maxLag = min(240, Int(effSr / 95.0))
            let winN = min(256, (n / decimate) - maxLag - 2)
            if winN > 64 {
                var energy0 = 0.0
                for i in 0..<winN {
                    let s = ordered[i * decimate]
                    energy0 += s * s
                }
                if energy0 > 1e-7 {
                    var bestCorr = 0.0
                    var seenNegative = false
                    var corrs = [Double](repeating: 0.0, count: maxLag + 2)
                    for lag in 1...maxLag {
                        var sum = 0.0
                        for i in 0..<winN {
                            sum += ordered[i * decimate] * ordered[(i + lag) * decimate]
                        }
                        let c = sum / energy0
                        corrs[lag] = c
                        if c < 0 { seenNegative = true }
                        if seenNegative && lag >= minLag && c > bestCorr {
                            bestCorr = c
                        }
                    }
                    let threshold = max(0.36, bestCorr * 0.84)
                    var chosenLag = 0
                    var dipped = false
                    if 2 < maxLag {
                        for lag in 2..<maxLag {
                            if corrs[lag] < 0 {
                                dipped = true
                                continue
                            }
                            if dipped && lag >= minLag && corrs[lag] >= threshold && corrs[lag] >= corrs[lag - 1] && corrs[lag] >= corrs[lag + 1] {
                                chosenLag = lag
                                break
                            }
                        }
                    }
                    if chosenLag >= minLag && chosenLag < maxLag {
                        let y1 = corrs[chosenLag - 1]
                        let y2 = corrs[chosenLag]
                        let y3 = corrs[chosenLag + 1]
                        let denom = y1 - 2.0 * y2 + y3
                        let delta = abs(denom) > 1e-6 ? 0.5 * (y1 - y3) / denom : 0.0
                        let refinedLag = Double(chosenLag) + min(0.5, max(-0.5, delta))
                        if refinedLag > 1.0 {
                            pitchHz = effSr / refinedLag
                        }
                    }
                }
            }
        }

        let packet = TelemetryPacket(
            dbfs: dbfs,
            instantDbfs: instantDbfs,
            peakDbfs: peakDbfs,
            bands: bands,
            wave: wave,
            pitchHz: pitchHz,
            centroidHz: centroidHz,
            flatness: flatness,
            zcr: zcr
        )
        onSample?(packet)
    }

    private func readSample(ptr: UnsafeMutableRawPointer, index: Int, isFloat: Bool, bits: Int) -> Double {
        if isFloat && bits == 32 {
            return Double(ptr.assumingMemoryBound(to: Float.self)[index])
        }
        if !isFloat && bits == 16 {
            return Double(ptr.assumingMemoryBound(to: Int16.self)[index]) / 32768.0
        }
        if !isFloat && bits == 32 {
            return Double(ptr.assumingMemoryBound(to: Int32.self)[index]) / 2147483648.0
        }
        return 0
    }
}

// MARK: - App Delegate & WKWebView Host

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var server: LocalHTTPServer!
    private let audioCapture = NativeAudioCapture()
    private var statusItem: NSStatusItem?
    private var statusReadingMenuItem: NSMenuItem?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let distURL = Bundle.main.resourceURL?.appendingPathComponent("dist")
            ?? URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("dist")

        server = LocalHTTPServer(rootURL: distURL)
        if !server.start() {
            let alert = NSAlert()
            alert.messageText = "启动本地页面服务失败"
            alert.informativeText = "无法在本地回环端口启动静守内置服务，请检查端口占用后重试。"
            alert.runModal()
            NSApp.terminate(nil)
            return
        }

        setupMenuBar()
        setupStatusBarHUD()
        setupWindowAndWebView()
    }

    func applicationWillTerminate(_ notification: Notification) {
        audioCapture.stop()
        server?.stop()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }

    private func setupMenuBar() {
        let mainMenu = NSMenu()

        // App Menu
        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于静守 · QuietGuard", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏静守", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出静守", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        // View Menu
        let viewItem = NSMenuItem()
        mainMenu.addItem(viewItem)
        let viewMenu = NSMenu(title: "视图")
        viewMenu.addItem(withTitle: "重新加载界面", action: #selector(reloadWebView), keyEquivalent: "r")
        viewMenu.addItem(withTitle: "进入 / 退出全屏", action: #selector(toggleWindowFullscreen), keyEquivalent: "f")
        viewItem.submenu = viewMenu

        // Window Menu
        let winItem = NSMenuItem()
        mainMenu.addItem(winItem)
        let winMenu = NSMenu(title: "窗口")
        winMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        winMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        winItem.submenu = winMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func reloadWebView() {
        webView.reload()
    }

    @objc private func toggleWindowFullscreen() {
        window.toggleFullScreen(nil)
    }

    private func setupStatusBarHUD() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        statusItem = item
        updateStatusBarHUD(db: 0, status: "idle", active: false)

        let menu = NSMenu()
        let readingItem = NSMenuItem(title: "静守 · 等待音频采集", action: nil, keyEquivalent: "")
        readingItem.isEnabled = false
        statusReadingMenuItem = readingItem
        menu.addItem(readingItem)
        menu.addItem(.separator())
        menu.addItem(withTitle: "显示静守主窗口", action: #selector(bringWindowToFront), keyEquivalent: "")
        menu.addItem(withTitle: "切换 3D 全息声学矩阵", action: #selector(openHoloTheme), keyEquivalent: "")
        menu.addItem(withTitle: "打开声学频谱实验室", action: #selector(openAcousticLab), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "退出静守", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.menu = menu
    }

    @objc private func bringWindowToFront() {
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
    }

    @objc private func openHoloTheme() {
        bringWindowToFront()
        webView.evaluateJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: '6' }));", completionHandler: nil)
    }

    @objc private func openAcousticLab() {
        bringWindowToFront()
        webView.evaluateJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l' }));", completionHandler: nil)
    }

    private func updateStatusBarHUD(db: Double, status: String, active: Bool) {
        guard let button = statusItem?.button else { return }
        let bars = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"]
        let barIndex = active ? min(bars.count - 1, max(0, Int(((db - 22.0) / 52.0) * Double(bars.count)))) : 0
        let dotColor: NSColor
        if !active {
            dotColor = NSColor.secondaryLabelColor
        } else if status == "breach" || status == "grace-buffer" {
            dotColor = NSColor(red: 0.97, green: 0.44, blue: 0.44, alpha: 1.0)
        } else if status == "warning" {
            dotColor = NSColor(red: 0.98, green: 0.75, blue: 0.14, alpha: 1.0)
        } else {
            dotColor = NSColor(red: 0.20, green: 0.83, blue: 0.60, alpha: 1.0)
        }

        let attr = NSMutableAttributedString(
            string: "● ",
            attributes: [
                .foregroundColor: dotColor,
                .font: NSFont.systemFont(ofSize: 10, weight: .bold),
            ]
        )
        let text = active
            ? String(format: "%.1f dB %@", db, bars[barIndex])
            : "静守待机"
        attr.append(NSAttributedString(
            string: text,
            attributes: [
                .font: NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .semibold),
            ]
        ))
        button.attributedTitle = attr
        statusReadingMenuItem?.title = active
            ? String(format: "静守实时声压：%.1f dB（%@）", db, status)
            : "静守 · 等待音频采集"
    }

    private func setupWindowAndWebView() {
        let contentController = WKUserContentController()
        contentController.add(self, name: "quietGuard")

        let bridgeScriptSource = """
        (function() {
          const pending = new Map();
          let seq = 1;
          window.__qgResolveNativeCall = function(id, ok, payload) {
            const entry = pending.get(id);
            if (!entry) return;
            pending.delete(id);
            if (ok) entry.resolve(payload);
            else entry.reject(new Error(String(payload || 'Native bridge error')));
          };
          function invoke(action, params) {
            return new Promise(function(resolve, reject) {
              const id = seq++;
              pending.set(id, { resolve: resolve, reject: reject });
              window.webkit.messageHandlers.quietGuard.postMessage({
                id: id,
                action: action,
                params: params || {}
              });
            });
          }
          window.__quietGuardNative = {
            isNativeMacApp: true,
            isNativeApp: true,
            platform: 'macos',
            getMicStatus: function() { return invoke('getMicStatus'); },
            getAudioDebugInfo: function() { return invoke('getAudioDebugInfo'); },
            requestMicrophone: function(deviceId) { return invoke('requestMicrophone', { deviceId: deviceId || '' }); },
            stopMicrophone: function() { return invoke('stopMicrophone'); },
            listDevices: function() { return invoke('listDevices'); },
            updateMenuBar: function(db, status, active) {
              return invoke('updateMenuBar', { db: db, status: status, active: !!active });
            },
            openExternalUrl: function(url) {
              return invoke('openExternalUrl', { url: url || '' });
            },
            exportFile: function(filename, base64Data) {
              return invoke('exportFile', { filename: filename, base64Data: base64Data });
            }
          };
        })();
        """

        let userScript = WKUserScript(source: bridgeScriptSource, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        contentController.addUserScript(userScript)

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.preferences.isElementFullscreenEnabled = true

        let frame = NSRect(x: 0, y: 0, width: 1360, height: 860)
        webView = WKWebView(frame: frame, configuration: config)
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        window = NSWindow(
            contentRect: frame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "蓝洞水族馆 · Blue Hole Focus"
        window.backgroundColor = NSColor(red: 0.027, green: 0.043, blue: 0.078, alpha: 1)
        window.appearance = NSAppearance(named: .darkAqua)
        window.minSize = NSSize(width: 980, height: 640)
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentView = webView
        window.delegate = self
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        let posixLocale = Locale(identifier: "en_US_POSIX")
        var jsEmitCount = 0
        audioCapture.onSample = { [weak self] packet in
            let bandList = packet.bands.map { String(format: "%.3f", locale: posixLocale, $0) }.joined(separator: ",")
            let waveList = packet.wave.map { String(format: "%.3f", locale: posixLocale, $0) }.joined(separator: ",")
            let js = String(
                format: "window.__onNativeAudioSample ? (window.__onNativeAudioSample({dbfs:%.2f,instantDbfs:%.2f,peakDbfs:%.2f,pitchHz:%.1f,centroidHz:%.1f,flatness:%.3f,zcr:%.3f,bands:[%@],wave:[%@]}), 'ok') : 'missing';",
                locale: posixLocale,
                packet.dbfs,
                packet.instantDbfs,
                packet.peakDbfs,
                packet.pitchHz,
                packet.centroidHz,
                packet.flatness,
                packet.zcr,
                bandList,
                waveList
            )
            jsEmitCount += 1
            let shouldLog = jsEmitCount <= 3 || jsEmitCount % 200 == 0
            DispatchQueue.main.async {
                self?.webView.evaluateJavaScript(js) { result, error in
                    if let error = error {
                        writeQuietGuardLog("evaluateJavaScript error: \(error.localizedDescription)")
                    } else if shouldLog || String(describing: result) != "Optional(ok)" {
                        writeQuietGuardLog("evaluateJavaScript result=\(String(describing: result))")
                    }
                }
            }
        }

        if let url = URL(string: "http://127.0.0.1:\(server.port)/") {
            webView.load(URLRequest(url: url))
        }
    }

    // MARK: - Native JS Bridge Handler

    private func resolveJS(id: Int, ok: Bool, payload: Any) {
        let jsonData = try? JSONSerialization.data(withJSONObject: [payload], options: [])
        let arrayStr = jsonData.flatMap { String(data: $0, encoding: .utf8) } ?? "[null]"
        let argLiteral = String(arrayStr.dropFirst().dropLast())
        let js = "window.__qgResolveNativeCall(\(id), \(ok ? "true" : "false"), \(argLiteral));"
        DispatchQueue.main.async { [weak self] in
            self?.webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let callId = body["id"] as? Int,
              let action = body["action"] as? String else { return }

        let params = body["params"] as? [String: Any] ?? [:]

        switch action {
        case "getMicStatus":
            resolveJS(id: callId, ok: true, payload: audioCapture.currentPermissionStatus())

        case "getAudioDebugInfo":
            resolveJS(id: callId, ok: true, payload: audioCapture.debugInfo())

        case "listDevices":
            resolveJS(id: callId, ok: true, payload: audioCapture.listInputDevices())

        case "requestMicrophone":
            let deviceId = params["deviceId"] as? String
            audioCapture.requestAndStart(deviceId: deviceId) { [weak self] ok, err in
                guard let self = self else { return }
                let result: [String: Any] = [
                    "ok": ok,
                    "error": err ?? "",
                    "devices": self.audioCapture.listInputDevices()
                ]
                self.resolveJS(id: callId, ok: true, payload: result)
            }

        case "stopMicrophone":
            audioCapture.stop()
            resolveJS(id: callId, ok: true, payload: true)

        case "updateMenuBar":
            let db = params["db"] as? Double ?? 0.0
            let status = params["status"] as? String ?? "idle"
            let active = params["active"] as? Bool ?? false
            DispatchQueue.main.async { [weak self] in
                self?.updateStatusBarHUD(db: db, status: status, active: active)
            }
            resolveJS(id: callId, ok: true, payload: true)

        case "openExternalUrl":
            let urlStr = params["url"] as? String ?? ""
            if let url = URL(string: urlStr), ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
                DispatchQueue.main.async {
                    NSWorkspace.shared.open(url)
                }
                resolveJS(id: callId, ok: true, payload: true)
            } else {
                resolveJS(id: callId, ok: true, payload: false)
            }

        case "exportFile":
            let filename = params["filename"] as? String ?? "export.dat"
            let base64 = params["base64Data"] as? String ?? ""
            guard let data = Data(base64Encoded: base64) else {
                resolveJS(id: callId, ok: true, payload: false)
                return
            }
            let panel = NSSavePanel()
            panel.nameFieldStringValue = filename
            panel.canCreateDirectories = true
            panel.beginSheetModal(for: window) { [weak self] response in
                if response == .OK, let dest = panel.url {
                    do {
                        try data.write(to: dest)
                        self?.resolveJS(id: callId, ok: true, payload: true)
                    } catch {
                        self?.resolveJS(id: callId, ok: true, payload: false)
                    }
                } else {
                    self?.resolveJS(id: callId, ok: true, payload: false)
                }
            }

        default:
            resolveJS(id: callId, ok: false, payload: "Unknown action: \(action)")
        }
    }

    // Fallback WebKit permission handler
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        decisionHandler(.grant)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "蓝洞水族馆"
        alert.informativeText = message
        alert.addButton(withTitle: "好")
        alert.beginSheetModal(for: window) { _ in
            completionHandler()
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "请确认"
        alert.informativeText = message
        alert.alertStyle = .warning
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn)
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
