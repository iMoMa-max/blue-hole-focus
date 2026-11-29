import AppKit
import Foundation

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: generate_icon <iconset_dir>\n", stderr)
    exit(1)
}

let iconsetURL = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: iconsetURL, withIntermediateDirectories: true)

func renderIcon(pixelSize: Int) -> NSBitmapImageRep {
    let size = CGFloat(pixelSize)
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: pixelSize,
        pixelsHigh: pixelSize,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    rep.size = NSSize(width: size, height: size)

    NSGraphicsContext.saveGraphicsState()
    let gfx = NSGraphicsContext(bitmapImageRep: rep)!
    NSGraphicsContext.current = gfx
    let ctx = gfx.cgContext

    // Outer padding matching macOS icon grid
    let pad = size * 0.08
    let rect = CGRect(x: pad, y: pad, width: size - pad * 2, height: size - pad * 2)
    let radius = rect.width * 0.225
    let roundedPath = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)

    ctx.saveGState()
    ctx.addPath(roundedPath)
    ctx.clip()

    // Deep ocean background gradient
    let cs = CGColorSpaceCreateDeviceRGB()
    let bgGrad = CGGradient(
        colorsSpace: cs,
        colors: [
            NSColor(red: 0.03, green: 0.14, blue: 0.25, alpha: 1).cgColor,
            NSColor(red: 0.03, green: 0.06, blue: 0.14, alpha: 1).cgColor
        ] as CFArray,
        locations: [0, 1]
    )!
    ctx.drawLinearGradient(
        bgGrad,
        start: CGPoint(x: size * 0.2, y: size),
        end: CGPoint(x: size * 0.8, y: 0),
        options: []
    )

    // Soft radial emerald/cyan aura
    let aura = CGGradient(
        colorsSpace: cs,
        colors: [
            NSColor(red: 0.06, green: 0.72, blue: 0.51, alpha: 0.35).cgColor,
            NSColor(red: 0.06, green: 0.72, blue: 0.51, alpha: 0).cgColor
        ] as CFArray,
        locations: [0, 1]
    )!
    ctx.drawRadialGradient(
        aura,
        startCenter: CGPoint(x: size * 0.5, y: size * 0.52),
        startRadius: 0,
        endCenter: CGPoint(x: size * 0.5, y: size * 0.52),
        endRadius: size * 0.42,
        options: []
    )

    // Outer glowing focus ring
    ctx.setStrokeColor(NSColor(red: 0.22, green: 0.74, blue: 0.97, alpha: 0.82).cgColor)
    ctx.setLineWidth(max(1.5, size * 0.045))
    let ringRect = rect.insetBy(dx: rect.width * 0.18, dy: rect.height * 0.18)
    ctx.strokeEllipse(in: ringRect)

    // Stylized guardian fish silhouette in center
    let cx = size * 0.52
    let cy = size * 0.5
    let s = size * 0.21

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

    // Fish eye
    ctx.setFillColor(NSColor(red: 0.03, green: 0.09, blue: 0.18, alpha: 1).cgColor)
    let eyeR = max(1, s * 0.11)
    ctx.fillEllipse(in: CGRect(x: cx + s * 0.42 - eyeR, y: cy + s * 0.12 - eyeR, width: eyeR * 2, height: eyeR * 2))

    ctx.restoreGState()

    // Subtle glass border
    ctx.addPath(roundedPath)
    ctx.setStrokeColor(NSColor(white: 1, alpha: 0.18).cgColor)
    ctx.setLineWidth(max(1, size * 0.012))
    ctx.strokePath()

    NSGraphicsContext.restoreGraphicsState()
    return rep
}

let sizes: [(String, Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024),
]

for (name, px) in sizes {
    let rep = renderIcon(pixelSize: px)
    let data = rep.representation(using: .png, properties: [:])!
    try data.write(to: iconsetURL.appendingPathComponent(name))
}
