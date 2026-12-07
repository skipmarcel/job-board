import AppKit
let S: CGFloat = 1024
let cs = CGColorSpaceCreateDeviceRGB()
let ctx = CGContext(data: nil, width: Int(S), height: Int(S), bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
// flip to top-left origin
ctx.translateBy(x: 0, y: S); ctx.scaleBy(x: 1, y: -1)
func c(_ h: UInt32, _ a: CGFloat = 1) -> CGColor { CGColor(red: CGFloat((h>>16)&255)/255, green: CGFloat((h>>8)&255)/255, blue: CGFloat(h&255)/255, alpha: a) }
// macOS icon grid: 824x824 tile, centred, ~185 corner radius
let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
let tilePath = CGPath(roundedRect: tile, cornerWidth: 185, cornerHeight: 185, transform: nil)
// drop shadow
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: c(0x000000, 0.35))
ctx.addPath(tilePath); ctx.setFillColor(c(0x2F5BEA)); ctx.fillPath()
ctx.restoreGState()
// gradient fill
ctx.saveGState(); ctx.addPath(tilePath); ctx.clip()
let g = CGGradient(colorsSpace: cs, colors: [c(0x4A74F5), c(0x2F5BEA), c(0x1E3FB0)] as CFArray, locations: [0, 0.5, 1])!
ctx.drawLinearGradient(g, start: CGPoint(x: 512, y: 100), end: CGPoint(x: 512, y: 924), options: [])
// soft top highlight
let hl = CGGradient(colorsSpace: cs, colors: [c(0xFFFFFF, 0.18), c(0xFFFFFF, 0)] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(hl, start: CGPoint(x: 512, y: 100), end: CGPoint(x: 512, y: 520), options: [])
ctx.restoreGState()
// briefcase from the app's 24-unit logo: scale and centre
let k: CGFloat = 22
let ox = 512 - 12*k, oy = 522 - 11.5*k
func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: ox + x*k, y: oy + y*k) }
let lw: CGFloat = 2*k
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: c(0x0A1A5C, 0.35))
ctx.setStrokeColor(c(0xFFFFFF)); ctx.setLineWidth(lw); ctx.setLineCap(.round); ctx.setLineJoin(.round)
let body = CGPath(roundedRect: CGRect(origin: p(3,7), size: CGSize(width: 18*k, height: 13*k)), cornerWidth: 2*k, cornerHeight: 2*k, transform: nil)
let path = CGMutablePath()
path.addPath(body)
// handle: M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2
path.move(to: p(8,7)); path.addLine(to: p(8,5))
path.addArc(tangent1End: p(8,3), tangent2End: p(10,3), radius: 2*k)
path.addLine(to: p(14,3))
path.addArc(tangent1End: p(16,3), tangent2End: p(16,5), radius: 2*k)
path.addLine(to: p(16,7))
// belt
path.move(to: p(3,13)); path.addLine(to: p(21,13))
ctx.addPath(path); ctx.strokePath()
ctx.restoreGState()
let img = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: img)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "icon_1024.png"))
