import AppKit

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
func ink(_ hex:Int) -> NSColor {
  NSColor(srgbRed:CGFloat(hex >> 16)/255,green:CGFloat(hex >> 8 & 255)/255,blue:CGFloat(hex & 255)/255,alpha:1)
}
func bubble(_ path:String, fill:Int, stroke:Bool=false){
  let p=NSBezierPath()
  var coords=path.split(separator:" ").makeIterator()
  func point()->NSPoint {NSPoint(x:Double(coords.next()!)!,y:1024-Double(coords.next()!)!)}
  while let op=coords.next(){
    switch op{
      case "M": p.move(to:point())
      case "L": p.line(to:point())
      case "C": let a=point(),b=point();p.curve(to:point(),controlPoint1:a,controlPoint2:b)
      default:p.close()
    }
  }
  if stroke {p.lineWidth=42;p.lineJoinStyle = .round;ink(0x22223B).setStroke();p.stroke()}
  ink(fill).setFill();p.fill()
}
func mark(_ rect:NSRect){
  NSGradient(starting:ink(0x383855),ending:ink(0x151528))!.draw(in:rect,angle:-90)
  bubble("M 569 442 L 655 442 C 860 442 860 706 733 747 L 739 816 C 738 831 725 833 714 826 L 615 762 L 569 762 C 359 762 359 442 569 442 Z",fill:0xFFA958)
  bubble("M 429 237 L 531 237 C 797 237 797 623 531 623 L 472 623 L 330 716 C 316 722 307 714 309 698 L 321 606 C 132 523 196 237 429 237 Z",fill:0xFFF4DC,stroke:true)
  for x in [414,549]{
    ink(0x22223B).setFill()
    NSBezierPath(roundedRect:NSRect(x:x-28,y:542,width:56,height:105),xRadius:28,yRadius:28).fill()
  }
  bubble("M 764 207 C 771 252 788 272 833 283 C 788 291 772 309 764 354 C 756 309 735 291 694 283 C 735 272 756 252 764 207 Z",fill:0xFFBF68)
}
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
    let tile = NSBezierPath(
      roundedRect: NSRect(x: 96, y: 96, width: 832, height: 832), xRadius: 187, yRadius: 187)
    c.saveGState()
    c.setShadow(
      offset: CGSize(width: 0, height: -12), blur: 22,
      color: NSColor.black.withAlphaComponent(0.28).cgColor)
    NSColor.black.setFill()
    tile.fill()
    c.restoreGState()
    tile.addClip()
    g.imageInterpolation = .high
    mark(tile.bounds)
    NSGraphicsContext.current = nil
    if n==512 && scale==1{
      try bitmap.representation(using:.png,properties:[:])!.write(to:folder.deletingLastPathComponent().appendingPathComponent("brand.png"))
    }
    let name = "icon_\(base)x\(base)" + (scale == 2 ? "@2x" : "") + ".png"
    try bitmap.representation(using: .png, properties: [:])!.write(
      to: folder.appendingPathComponent(name))
  }
}

let bubble = NSImage(systemSymbolName: "bubble.left.and.bubble.right.fill", accessibilityDescription: nil)!
let tray = NSBitmapImageRep(data: bubble.withSymbolConfiguration(.init(pointSize: 36, weight: .regular))!.tiffRepresentation!)!
try tray.representation(using: .png, properties: [:])!.write(to: folder.deletingLastPathComponent().appendingPathComponent("tray.png"))
