import Vision
import ImageIO
import Foundation

let data = FileHandle.standardInput.readDataToEndOfFile()
guard data.count <= 2_500_000,
      let source = CGImageSourceCreateWithData(data as CFData, nil),
      let attrs = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString:Any],
      let width = attrs[kCGImagePropertyPixelWidth] as? Int, width <= 2048,
      let height = attrs[kCGImagePropertyPixelHeight] as? Int, height <= 2048
else { exit(1) }
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
request.usesLanguageCorrection = false
try VNImageRequestHandler(data: data, options: [:]).perform([request])
let lines = request.results?.compactMap { $0.topCandidates(1).first?.string } ?? []
print(lines.joined(separator: "\n").prefix(3500))
