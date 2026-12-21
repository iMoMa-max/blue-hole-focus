import Foundation
import WebKit

/// Native iOS/iPadOS WKURLSchemeHandler serving the embedded `Web/` SPA offline
/// under `bluehole://app/` — immune to iOS background socket suspension & ATS blocks.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootURL: URL

    init(rootURL: URL) {
        self.rootURL = rootURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let reqURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }

        let rawPath = reqURL.path
        let cleanRel: String
        if rawPath.isEmpty || rawPath == "/" {
            cleanRel = "index.html"
        } else {
            cleanRel = String(rawPath.dropFirst())
        }
        let decodedRel = cleanRel.removingPercentEncoding ?? cleanRel

        if decodedRel.contains("..") {
            respond(task: urlSchemeTask, url: reqURL, statusCode: 403, mime: "text/plain", data: Data("Forbidden".utf8))
            return
        }

        let targetURL = rootURL.appendingPathComponent(decodedRel)
        let fallbackURL = rootURL.appendingPathComponent("index.html")
        let fileURL = FileManager.default.fileExists(atPath: targetURL.path) ? targetURL : fallbackURL

        guard let data = try? Data(contentsOf: fileURL) else {
            respond(task: urlSchemeTask, url: reqURL, statusCode: 404, mime: "text/plain", data: Data("Not Found".utf8))
            return
        }

        let mime = mimeType(for: fileURL.pathExtension.lowercased())
        respond(task: urlSchemeTask, url: reqURL, statusCode: 200, mime: mime, data: data)
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Synchronous bundle reads complete immediately.
    }

    private func respond(task: WKURLSchemeTask, url: URL, statusCode: Int, mime: String, data: Data) {
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store",
        ]
        if let response = HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            task.didReceive(response)
            task.didReceive(data)
            task.didFinish()
        } else {
            task.didFailWithError(URLError(.cannotDecodeContentData))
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
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }
}
