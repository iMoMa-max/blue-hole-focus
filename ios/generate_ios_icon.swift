import AppKit
import Foundation

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: generate_ios_icon <assets_xcassets_dir>\n", stderr)
    exit(1)
}

let assetsURL = URL(fileURLWithPath: CommandLine.arguments[1])
let appIconDir = assetsURL.appendingPathComponent("AppIcon.appiconset")
let launchBgDir = assetsURL.appendingPathComponent("LaunchBackground.colorset")
try FileManager.default.createDirectory(at: appIconDir, withIntermediateDirectories: true)
try FileManager.default.createDirectory(at: launchBgDir, withIntermediateDirectories: true)

func renderOpaqueIOSIcon(pixelSize: Int) -> Data {
    let size = CGFloat(pixelSize)
    let cs = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: pixelSize,
        height: pixelSize,
        bitsPerComponent: 8,
        bytesPerRow: pixelSize * 4,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    ) else {
        fatalError("Failed to create CGContext")
    }
    let rect = CGRect(x: 0, y: 0, width: size, height: size)

    let bgGrad = CGGradient(
        colorsSpace: cs,
        colors: [
            NSColor(red: 0.03, green: 0.16, blue: 0.28, alpha: 1).cgColor,
            NSColor(red: 0.02, green: 0.05, blue: 0.12, alpha: 1).cgColor
        ] as CFArray,
        locations: [0, 1]
    )!
    ctx.drawLinearGradient(
        bgGrad,
        start: CGPoint(x: size * 0.2, y: size),
        end: CGPoint(x: size * 0.8, y: 0),
        options: []
    )

    let aura = CGGradient(
        colorsSpace: cs,
        colors: [
            NSColor(red: 0.06, green: 0.72, blue: 0.51, alpha: 0.36).cgColor,
            NSColor(red: 0.06, green: 0.72, blue: 0.51, alpha: 0).cgColor
        ] as CFArray,
        locations: [0, 1]
    )!
    ctx.drawRadialGradient(
        aura,
        startCenter: CGPoint(x: size * 0.5, y: size * 0.52),
        startRadius: 0,
        endCenter: CGPoint(x: size * 0.5, y: size * 0.52),
        endRadius: size * 0.45,
        options: []
    )

    // Outer focus sonar ring
    ctx.setStrokeColor(NSColor(red: 0.22, green: 0.74, blue: 0.97, alpha: 0.85).cgColor)
    ctx.setLineWidth(max(2.0, size * 0.044))
    let ringRect = rect.insetBy(dx: size * 0.19, dy: size * 0.19)
    ctx.strokeEllipse(in: ringRect)

    // Stylized guardian fish silhouette
    let cx = size * 0.52
    let cy = size * 0.5
    let s = size * 0.22

    let fishPath = CGMutablePath()
    fishPath.move(to: CGPoint(x: cx + s * 0.92, y: cy))
    fishPath.addQuadCurve(
        to: CGPoint(x: cx - s * 0.48, y: cy + s * 0.16),
        control: CGPoint(x: cx + s * 0.25, y: cy + s * 0.68)
    )
    fishPath.addLine(to: CGPoint(x: cx - s * 0.95, y: cy + s * 0.5))
    fishPath.addLine(to: CGPoint(x: cx - s * 0.78, y: cy))
    fishPath.addLine(to: CGPoint(x: cx - s * 0.95, y: cy - s * 0.5))
    fishPath.addLine(to: CGPoint(x: cx - s * 0.48, y: cy - s * 0.16))
    fishPath.addQuadCurve(
        to: CGPoint(x: cx + s * 0.92, y: cy),
        control: CGPoint(x: cx + s * 0.25, y: cy - s * 0.68)
    )
    fishPath.closeSubpath()

    ctx.addPath(fishPath)
    ctx.setFillColor(NSColor(red: 0.20, green: 0.83, blue: 0.60, alpha: 1).cgColor)
    ctx.fillPath()

    // Eye
    ctx.setFillColor(NSColor(red: 0.02, green: 0.08, blue: 0.16, alpha: 1).cgColor)
    let eyeR = max(2, s * 0.11)
    ctx.fillEllipse(in: CGRect(x: cx + s * 0.42 - eyeR, y: cy + s * 0.12 - eyeR, width: eyeR * 2, height: eyeR * 2))

    let cgImg = ctx.makeImage()!
    let rep = NSBitmapImageRep(cgImage: cgImg)
    return rep.representation(using: .png, properties: [:])!
}

let pngData = renderOpaqueIOSIcon(pixelSize: 1024)
try pngData.write(to: appIconDir.appendingPathComponent("AppIcon-1024.png"))

let rootContents = """
{
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
"""
try rootContents.write(to: assetsURL.appendingPathComponent("Contents.json"), atomically: true, encoding: .utf8)

let appIconContents = """
{
  "images" : [
    {
      "filename" : "AppIcon-1024.png",
      "idiom" : "universal",
      "platform" : "ios",
      "size" : "1024x1024"
    }
  ],
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
"""
try appIconContents.write(to: appIconDir.appendingPathComponent("Contents.json"), atomically: true, encoding: .utf8)

let launchBgContents = """
{
  "colors" : [
    {
      "color" : {
        "color-space" : "srgb",
        "components" : {
          "alpha" : "1.000",
          "blue" : "0.071",
          "green" : "0.043",
          "red" : "0.020"
        }
      },
      "idiom" : "universal"
    }
  ],
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
"""
try launchBgContents.write(to: launchBgDir.appendingPathComponent("Contents.json"), atomically: true, encoding: .utf8)
print("Generated iOS/iPadOS Assets.xcassets cleanly.")
