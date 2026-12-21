import SafariServices
import UIKit
import WebKit

final class ViewController: UIViewController, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    private var webView: WKWebView!
    private var schemeHandler: BundleSchemeHandler?
    private let audioCapture = NativeAudioCapture()

    override var preferredStatusBarStyle: UIStatusBarStyle {
        .lightContent
    }

    override var prefersHomeIndicatorAutoHidden: Bool {
        true
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.02, green: 0.043, blue: 0.071, alpha: 1.0)

        // Keep iPad / iPhone screen awake while focusing on the aquarium
        UIApplication.shared.isIdleTimerDisabled = true

        guard let webRoot = Bundle.main.url(forResource: "Web", withExtension: nil) else {
            showFatalMessage("未找到内置 Web 资源目录，请重新构建蓝洞水族馆。")
            return
        }

        let handler = BundleSchemeHandler(rootURL: webRoot)
        self.schemeHandler = handler

        let contentController = WKUserContentController()
        contentController.add(self, name: "quietGuard")

        let bridgeJS = """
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
            platform: 'ios',
            getMicStatus: function() { return invoke('getMicStatus'); },
            getAudioDebugInfo: function() { return invoke('getAudioDebugInfo'); },
            requestMicrophone: function(deviceId) { return invoke('requestMicrophone', { deviceId: deviceId || '' }); },
            stopMicrophone: function() { return invoke('stopMicrophone'); },
            listDevices: function() { return invoke('listDevices'); },
            openExternalUrl: function(url) { return invoke('openExternalUrl', { url: url || '' }); },
            exportFile: function(filename, base64Data) {
              return invoke('exportFile', { filename: filename, base64Data: base64Data });
            }
          };
        })();
        """
        contentController.addUserScript(
            WKUserScript(source: bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.setURLSchemeHandler(handler, forURLScheme: "bluehole")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        audioCapture.onSample = { [weak self] packet in
            let payload: [String: Any] = [
                "dbfs": packet.dbfs,
                "instantDbfs": packet.instantDbfs,
                "peakDbfs": packet.peakDbfs,
                "bands": packet.bands,
                "wave": packet.wave,
                "pitchHz": packet.pitchHz,
                "centroidHz": packet.centroidHz,
                "flatness": packet.flatness,
                "zcr": packet.zcr,
            ]
            guard let data = try? JSONSerialization.data(withJSONObject: payload),
                  let json = String(data: data, encoding: .utf8) else { return }
            let js = "if(window.__onNativeAudioSample){window.__onNativeAudioSample(\(json));}"
            DispatchQueue.main.async {
                self?.webView?.evaluateJavaScript(js, completionHandler: nil)
            }
        }

        if let url = URL(string: "bluehole://app/index.html") {
            webView.load(URLRequest(url: url))
        }
    }

    deinit {
        audioCapture.stop()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        NSLog("BlueHoleAquarium provisional load error: %@", error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        NSLog("BlueHoleAquarium load error: %@", error.localizedDescription)
    }

    private func showFatalMessage(_ text: String) {
        let label = UILabel(frame: view.bounds.insetBy(dx: 32, dy: 32))
        label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        label.textColor = .white
        label.textAlignment = .center
        label.numberOfLines = 0
        label.text = text
        view.addSubview(label)
    }

    // MARK: - Native JS Bridge

    private func resolveJS(id: Int, ok: Bool, payload: Any) {
        let jsonData = try? JSONSerialization.data(withJSONObject: [payload], options: [])
        let arrayStr = jsonData.flatMap { String(data: $0, encoding: .utf8) } ?? "[null]"
        let argLiteral = String(arrayStr.dropFirst().dropLast())
        let js = "window.__qgResolveNativeCall(\(id), \(ok ? "true" : "false"), \(argLiteral));"
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(js, completionHandler: nil)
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
                    "devices": self.audioCapture.listInputDevices(),
                ]
                self.resolveJS(id: callId, ok: true, payload: result)
            }

        case "stopMicrophone":
            audioCapture.stop()
            resolveJS(id: callId, ok: true, payload: true)

        case "openExternalUrl":
            let urlStr = params["url"] as? String ?? ""
            if let url = URL(string: urlStr), ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
                DispatchQueue.main.async { [weak self] in
                    let safari = SFSafariViewController(url: url)
                    safari.preferredBarTintColor = UIColor(red: 0.03, green: 0.08, blue: 0.14, alpha: 1.0)
                    safari.preferredControlTintColor = UIColor(red: 0.22, green: 0.74, blue: 0.97, alpha: 1.0)
                    self?.present(safari, animated: true)
                }
                resolveJS(id: callId, ok: true, payload: true)
            } else {
                resolveJS(id: callId, ok: true, payload: false)
            }

        case "exportFile":
            let filename = params["filename"] as? String ?? "bluehole-export.dat"
            let base64 = params["base64Data"] as? String ?? ""
            guard let data = Data(base64Encoded: base64) else {
                resolveJS(id: callId, ok: true, payload: false)
                return
            }
            let tmpURL = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
            do {
                try data.write(to: tmpURL)
                DispatchQueue.main.async { [weak self] in
                    guard let self = self else { return }
                    let activity = UIActivityViewController(activityItems: [tmpURL], applicationActivities: nil)
                    if let popover = activity.popoverPresentationController {
                        popover.sourceView = self.view
                        popover.sourceRect = CGRect(x: self.view.bounds.midX, y: 60, width: 1, height: 1)
                    }
                    self.present(activity, animated: true)
                }
                resolveJS(id: callId, ok: true, payload: true)
            } catch {
                resolveJS(id: callId, ok: true, payload: false)
            }

        default:
            resolveJS(id: callId, ok: false, payload: "Unknown action: \(action)")
        }
    }

    // MARK: - WKUIDelegate

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: "蓝洞水族馆", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "好", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: "请确认", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "确定", style: .destructive) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}
