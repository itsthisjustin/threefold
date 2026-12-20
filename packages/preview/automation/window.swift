// Capture just the running game's window. Never prompt for permission
// and never fall back to a display or another application's window.
import AppKit
import CoreGraphics
import Foundation
import ImageIO
import ScreenCaptureKit
import UniformTypeIdentifiers

func unavailable(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(2)
}

guard CommandLine.arguments.count == 3, let pid = Int32(CommandLine.arguments[1]), pid > 0 else {
    unavailable("Expected a game PID and an output PNG")
}
guard CGPreflightScreenCaptureAccess() else {
    unavailable("Native screenshots need Screen Recording permission for this process")
}

if #available(macOS 14.0, *) {
    _ = NSApplication.shared
    do {
        let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        let candidates = content.windows.filter {
            $0.owningApplication?.processID == pid && $0.windowLayer == 0 &&
            $0.frame.width > 0 && $0.frame.height > 0
        }
        guard let window = candidates.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else {
            unavailable("No visible window for the running game")
        }
        let filter = SCContentFilter(desktopIndependentWindow: window)
        let config = SCStreamConfiguration()
        let scale = CGFloat(filter.pointPixelScale)
        config.width = Int((filter.contentRect.width * scale).rounded())
        config.height = Int((filter.contentRect.height * scale).rounded())
        config.showsCursor = false
        config.ignoreShadowsSingleWindow = true
        let image: CGImage = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        let file = URL(fileURLWithPath: CommandLine.arguments[2])
        guard let dest = CGImageDestinationCreateWithURL(file as CFURL, UTType.png.identifier as CFString, 1, nil) else {
            unavailable("Could not create the screenshot file")
        }
        CGImageDestinationAddImage(dest, image, nil)
        guard CGImageDestinationFinalize(dest) else { unavailable("Could not save the screenshot") }
    } catch { unavailable(error.localizedDescription) }
} else {
    unavailable("Window capture needs macOS 14 or later")
}
