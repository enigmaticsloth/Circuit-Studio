// 直接畫入透明 Retina 點陣圖，避免 Quick Look 在圓角外補白。
import Cocoa

func color(_ hex: Int) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 255)/255, green: CGFloat((hex >> 8) & 255)/255,
            blue: CGFloat(hex & 255)/255, alpha: 1)
}
func image(_ size: Int, document: Bool) throws -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
                               bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                               colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let context = NSGraphicsContext(bitmapImageRep: rep)!
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = context
    context.cgContext.clear(CGRect(x: 0, y: 0, width: size, height: size))
    context.cgContext.scaleBy(x: CGFloat(size)/1024, y: CGFloat(size)/1024)
    if document {
        let page = NSBezierPath()
        page.move(to: NSPoint(x: 145, y: 140))
        page.line(to: NSPoint(x: 145, y: 884))
        page.curve(to: NSPoint(x: 225, y: 964), controlPoint1: NSPoint(x: 145, y: 936), controlPoint2: NSPoint(x: 165, y: 964))
        page.line(to: NSPoint(x: 644, y: 964))
        page.line(to: NSPoint(x: 879, y: 729))
        page.line(to: NSPoint(x: 879, y: 140))
        page.curve(to: NSPoint(x: 799, y: 60), controlPoint1: NSPoint(x: 879, y: 88), controlPoint2: NSPoint(x: 859, y: 60))
        page.line(to: NSPoint(x: 225, y: 60))
        page.curve(to: NSPoint(x: 145, y: 140), controlPoint1: NSPoint(x: 165, y: 60), controlPoint2: NSPoint(x: 145, y: 88))
        page.close()
        NSGradient(starting: color(0xfffef8), ending: color(0xd9e9df))!.draw(in: page, angle: -90)
        color(0x99b4a8).setStroke()
        page.lineWidth = 6
        page.stroke()
        let fold = NSBezierPath()
        fold.move(to: NSPoint(x: 644, y: 964))
        fold.line(to: NSPoint(x: 644, y: 799))
        fold.curve(to: NSPoint(x: 714, y: 729), controlPoint1: NSPoint(x: 644, y: 753), controlPoint2: NSPoint(x: 668, y: 729))
        fold.line(to: NSPoint(x: 879, y: 729))
        fold.close()
        color(0xaec7bc).setFill()
        fold.fill()
        context.cgContext.translateBy(x: 512, y: 426)
        context.cgContext.scaleBy(x: 0.62, y: 0.62)
        context.cgContext.translateBy(x: -512, y: -512)
    }
    let base = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 186, yRadius: 186)
    NSGradient(starting: color(0x397565), ending: color(0x133c34))!.draw(in: base, angle: -70)
    let path = NSBezierPath()
    path.move(to: NSPoint(x: 675, y: 726))
    path.line(to: NSPoint(x: 489, y: 726))
    path.appendArc(withCenter: NSPoint(x: 489, y: 512), radius: 214, startAngle: 90, endAngle: 270)
    path.line(to: NSPoint(x: 675, y: 298))
    path.move(to: NSPoint(x: 441, y: 512))
    path.line(to: NSPoint(x: 726, y: 512))
    path.lineWidth = size <= 32 ? 66 : 53
    path.lineCapStyle = .round
    color(0xfff9e6).setStroke()
    path.stroke()
    for y in [298, 726] {
        let ring = NSBezierPath(ovalIn: NSRect(x: 616, y: y-59, width: 118, height: 118))
        ring.lineWidth = 39
        color(0x235447).setFill()
        ring.fill()
        ring.stroke()
    }
    color(0xf7c379).setFill()
    NSBezierPath(ovalIn: NSRect(x: 654, y: 438, width: 148, height: 148)).fill()
    context.flushGraphics()
    return rep.representation(using: .png, properties: [:])!
}
// ICNS 以大端序記錄每個 PNG 圖層的長度，包含標頭本身。
func chunk(_ code: String, _ bytes: Data) -> Data {
    var result = Data(code.utf8)
    var length = UInt32(bytes.count + 8).bigEndian
    withUnsafeBytes(of: &length) { result.append(contentsOf: $0) }
    result.append(bytes)
    return result
}
let base = URL(fileURLWithPath: CommandLine.arguments[1])
let layers = [("icp4", 16), ("icp5", 32), ("icp6", 64), ("ic07", 128),
              ("ic08", 256), ("ic09", 512), ("ic10", 1024),
              ("ic11", 32), ("ic12", 64), ("ic13", 256), ("ic14", 512)]
for kind in ["AppIcon", "ProjectIcon"] {
    var contents = Data()
    for (code, size) in layers {
        let png = try image(size, document: kind == "ProjectIcon")
        contents.append(chunk(code, png))
    }
    try chunk("icns", contents).write(to: base.appendingPathComponent(kind + ".icns"))
}
