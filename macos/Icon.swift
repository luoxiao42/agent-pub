import AppKit

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
for base in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let n = base * scale
    let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: n, pixelsHigh: n, bitsPerSample: 8, samplesPerPixel: 4,
      hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let g = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.current = g
    let c = g.cgContext
    c.scaleBy(x: CGFloat(n) / 1024, y: CGFloat(n) / 1024)
    func color(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> NSColor {
      NSColor(srgbRed: r / 255, green: g / 255, blue: b / 255, alpha: 1)
    }
    let tile = NSBezierPath(
      roundedRect: NSRect(x: 96, y: 96, width: 832, height: 832), xRadius: 187, yRadius: 187)
    c.saveGState()
    c.setShadow(
      offset: CGSize(width: 0, height: -12), blur: 22,
      color: NSColor.black.withAlphaComponent(0.28).cgColor)
    color(233, 124, 65).setFill()
    tile.fill()
    c.restoreGState()
    NSGradient(starting: color(255, 202, 139), ending: color(255, 133, 67))!.draw(
      in: tile, angle: -90)
    color(48, 40, 34).setFill()
    NSBezierPath(
      roundedRect: NSRect(x: 213, y: 341, width: 598, height: 420), xRadius: 154, yRadius: 154
    ).fill()
    let tail = NSBezierPath()
    tail.move(to: NSPoint(x: 346, y: 383))
    tail.line(to: NSPoint(x: 346, y: 226))
    tail.line(to: NSPoint(x: 521, y: 383))
    tail.fill()
    for x in [409, 615] {
      (x == 409 ? color(255, 251, 235) : color(255, 156, 81)).setFill()
      NSBezierPath(ovalIn: NSRect(x: x - 54, y: 497, width: 108, height: 108)).fill()
    }
    NSGraphicsContext.current = nil
    let name = "icon_\(base)x\(base)" + (scale == 2 ? "@2x" : "") + ".png"
    try bitmap.representation(using: .png, properties: [:])!.write(
      to: folder.appendingPathComponent(name))
  }
}
