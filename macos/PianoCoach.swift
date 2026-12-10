import AppKit
import WebKit

@main
final class PianoCoach: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    static func main() {
        let app = NSApplication.shared
        let delegate = PianoCoach()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }

    let base: URL = {
        let setting = ProcessInfo.processInfo.environment["PIANO_COACH_PORT"] ?? "8851"
        let port = UInt16(setting).flatMap { $0 > 0 ? $0 : nil } ?? 8851
        return URL(string: "http://127.0.0.1:\(port)")!
    }()
    var window: NSWindow!
    var web: WKWebView!
    var child: Process?
    var attempts = 0
    var closing = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let configuration = WKWebViewConfiguration()
        configuration.mediaTypesRequiringUserActionForPlayback = []
        web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 830),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "Piano Coach"
        window.contentView = web
        window.minSize = NSSize(width: 380, height: 460)
        window.center()
        window.setFrameAutosaveName("PianoCoachWorkspace")
        makeMenu()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        web.loadHTMLString("<body style='background:#17191b;color:#eee;padding:48px;font:20px system-ui'>Opening Piano Coach…</body>", baseURL: nil)
        connect()
    }

    func makeMenu() {
        let bar = NSMenu()
        func menu(_ name: String) -> NSMenu {
            let item = bar.addItem(withTitle: name, action: nil, keyEquivalent: "")
            let result = NSMenu(title: name)
            item.submenu = result
            return result
        }
        let app = menu("Piano Coach")
        app.addItem(withTitle: "About Piano Coach", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(withTitle: "Quit Piano Coach", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = menu("Edit")
        for (label, action, key) in [("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")] {
            edit.addItem(withTitle: label, action: Selector(action), keyEquivalent: key)
        }
        let practice = menu("Practice")
        for (label, path, key) in [("Profile","profile","1"),("Learning Path","learn","2"),("Repertoire","perform","3"),("Practice History","progress","4"),("Next Practice","next","5"),("Play It Two Ways","voicing","6")] {
            let item = practice.addItem(withTitle: label, action: #selector(go(_:)), keyEquivalent: key)
            item.representedObject = path
            item.target = self
        }
        practice.addItem(.separator())
        let external = practice.addItem(withTitle: "Open Current Page in Browser", action: #selector(openBrowser), keyEquivalent: "b")
        external.target = self
        NSApp.mainMenu = bar
    }

    @objc func go(_ sender: NSMenuItem) {
        if let path = sender.representedObject as? String { load(path) }
    }

    func load(_ path: String) {
        web.load(URLRequest(url: base.appendingPathComponent(path)))
    }

    @objc func openBrowser() {
        NSWorkspace.shared.open(web.url.flatMap { isLocal($0) ? $0 : nil } ?? base.appendingPathComponent("profile"))
    }

    func isLocal(_ url: URL) -> Bool {
        url.scheme == "http" && url.host == base.host && url.port == base.port
    }

    func connect() {
        guard !closing else { return }
        var request = URLRequest(url: base.appendingPathComponent("coach-health"))
        request.timeoutInterval = 1
        request.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            DispatchQueue.main.async {
                guard let self = self, !self.closing else { return }
                if let response = response as? HTTPURLResponse {
                    if response.statusCode == 200, let data = data,
                       let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                       json["app"] as? String == "piano-coach", json["protocol"] as? Int == 1 {
                        if (json["features"] as? [String])?.contains("voicing") == true {
                            self.load("profile")
                        } else {
                            self.problem("An older Piano Coach service is running. Quit the older app or restart the updated source service, then reopen Piano Coach.")
                        }
                    } else {
                        self.problem("A different service is using the coach’s local port. Close it before opening Piano Coach.")
                    }
                    return
                }
                if self.child == nil {
                    let runner = Process()
                    runner.executableURL = Bundle.main.resourceURL!.appendingPathComponent("service/piano-service")
                    do { try runner.run(); self.child = runner }
                    catch { self.problem(error.localizedDescription); return }
                }
                self.attempts += 1
                if self.attempts > 40 || self.child?.isRunning == false {
                    self.problem("The local coach could not start. Check that the coach’s local port is available.")
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.connect() }
                }
            }
        }.resume()
    }

    func problem(_ text: String) {
        let alert = NSAlert()
        alert.messageText = "Piano Coach could not open"
        alert.informativeText = text
        alert.runModal()
        NSApp.terminate(nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if url.scheme == "about" { decisionHandler(.allow); return }
        if isLocal(url) || url.scheme == "blob" {
            if action.shouldPerformDownload { decisionHandler(.download); return }
            if action.targetFrame == nil && isLocal(url) {
                webView.load(action.request)
                decisionHandler(.cancel)
            } else { decisionHandler(.allow) }
        } else {
            if action.navigationType == .linkActivated && ["https","http"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.url : nil) }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { result in completionHandler(result == .alertFirstButtonReturn) }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        closing = true
        if child?.isRunning == true { child?.terminate() }
    }
}
