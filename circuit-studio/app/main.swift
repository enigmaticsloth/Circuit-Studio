// Circuit Studio — macOS 原生外殼（WKWebView）
// 職責：視窗與選單、載入本地 web 資源、下載→儲存面板、<input type=file>→開啟面板、
//       confirm/alert→NSAlert、自動儲存橋接（Application Support）。
import Cocoa
import WebKit
import UniformTypeIdentifiers

final class DownloadHandler: NSObject, WKDownloadDelegate {
    func download(_ download: WKDownload,
                  decideDestinationUsing response: URLResponse,
                  suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.canCreateDirectories = true
        panel.begin { result in
            completionHandler(result == .OK ? panel.url : nil)
        }
    }
    func downloadDidFinish(_ download: WKDownload) {}
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        NSSound.beep()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, NSWindowDelegate, WKScriptMessageHandlerWithReply {
    var window: NSWindow!
    var webView: WKWebView!
    let downloadHandler = DownloadHandler()
    private var documentURL: URL?
    private var pendingURL: URL?
    private var incomingURL: URL?
    private var pageReady = false
    private var checkingClose = false
    private var mayQuit = false

    private static let projectType = UTType(exportedAs: "com.hsuanlin.circuitstudio.project", conformingTo: .json)

    static let supportDir: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Circuit Studio", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()
    static let autosaveFile = supportDir.appendingPathComponent("cs-autosave.json")

    private func applyTheme(dark: Bool) {
        window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        window.backgroundColor = dark
            ? NSColor(srgbRed: 34/255, green: 43/255, blue: 41/255, alpha: 1)
            : NSColor(srgbRed: 1, green: 254/255, blue: 250/255, alpha: 1)
        webView.underPageBackgroundColor = window.backgroundColor
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        let ucc = config.userContentController

        let dark = UserDefaults.standard.bool(forKey: "darkAppearance")
        let theme = dark ? "dark" : "light"
        ucc.addUserScript(WKUserScript(source: "window.__CS_NATIVE_THEME = '\(theme)';",
                                       injectionTime: .atDocumentStart, forMainFrameOnly: true))

        // 上次的草稿只提供給手動復原，啟動時不自動開啟。
        if let saved = try? String(contentsOf: Self.autosaveFile, encoding: .utf8),
           let literal = try? JSONSerialization.data(withJSONObject: saved, options: .fragmentsAllowed),
           let js = String(data: literal, encoding: .utf8) {
            ucc.addUserScript(WKUserScript(
                source: "window.__CS_NATIVE_AUTOSAVE = \(js);",
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        ucc.addScriptMessageHandler(self, contentWorld: .page, name: "csProject")

        webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = self
        webView.navigationDelegate = self

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.delegate = self
        applyTheme(dark: dark)
        window.titlebarAppearsTransparent = true
        window.titlebarSeparatorStyle = .none
        window.title = "Circuit Studio"
        window.minSize = NSSize(width: 980, height: 620)
        window.contentView = webView
        window.setFrameAutosaveName("CircuitStudioMain")
        if window.frame.width < 200 { window.center() }
        window.makeKeyAndOrderFront(nil)

        let webDir = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        webView.loadFileURL(webDir.appendingPathComponent("index.html"), allowingReadAccessTo: webDir)
        NSApp.activate(ignoringOtherApps: true)
    }

    // 視窗關閉和 ⌘Q 共用同一個未存檢查。等待時讓網頁及原生儲存面板繼續處理事件。
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if !mayQuit { NSApp.terminate(nil) }
        return mayQuit
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if mayQuit || !pageReady { return .terminateNow }
        if !checkingClose {
            checkingClose = true
            webView.callAsyncJavaScript("return await CS.project.requestClose()", arguments: [:],
                                        in: nil, in: .page) { result in
                self.checkingClose = false
                switch result {
                case .success(let answer):
                    guard answer as? Bool == true else { return }
                case .failure:
                    let alert = NSAlert()
                    alert.messageText = "Could not verify whether your changes were saved"
                    alert.informativeText = "Quitting now may discard your changes."
                    alert.addButton(withTitle: "Cancel")
                    alert.addButton(withTitle: "Quit Anyway")
                    guard alert.runModal() == .alertSecondButtonReturn else { return }
                }
                self.mayQuit = true
                sender.terminate(nil)
            }
        }
        return .terminateCancel
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        if incomingURL != nil { js("CS.project.openIncoming()") }
    }

    // 僅處理明確交給本 App 的單一專案，不接管系統的 JSON 關聯。
    func application(_ application: NSApplication, open urls: [URL]) {
        guard urls.count == 1, let url = urls.first, url.isFileURL,
              ["cstudio", "json"].contains(url.pathExtension.lowercased()) else {
            let alert = NSAlert()
            alert.messageText = "Open one Circuit Studio project at a time."
            alert.runModal()
            return
        }
        incomingURL = url
        if pageReady { js("CS.project.openIncoming()") }
    }

    // 由原生端保留使用者透過開啟、儲存面板選定的檔案位置。
    // 直到驗證通過且使用者同意切換後，才將剛開啟的 URL 設為儲存目標。
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.name == "csProject", message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any], let action = body["action"] as? String else {
            replyHandler(nil, "Unrecognized project operation")
            return
        }
        func openFile(_ url: URL) {
            do {
                let text = try String(contentsOf: url, encoding: .utf8)
                self.pendingURL = url
                replyHandler(["name": url.lastPathComponent, "text": text], nil)
            } catch { replyHandler(nil, "Could not read this project. " + error.localizedDescription) }
        }
        switch action {
        case "theme":
            let dark = body["theme"] as? String == "dark"
            UserDefaults.standard.set(dark, forKey: "darkAppearance")
            applyTheme(dark: dark)
            replyHandler(true, nil)
        case "title":
            window.title = (body["name"] as? String ?? "Untitled") + " — Circuit Studio"
            window.isDocumentEdited = body["dirty"] as? Bool ?? false
            replyHandler(true, nil)
        case "incoming":
            guard let url = incomingURL else { replyHandler(NSNull(), nil); return }
            incomingURL = nil
            openFile(url)
        case "open":
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [Self.projectType, .json]
            panel.allowsMultipleSelection = false
            panel.canChooseDirectories = false
            panel.beginSheetModal(for: window) { result in
                guard result == .OK, let url = panel.url else { replyHandler(NSNull(), nil); return }
                openFile(url)
            }
        case "activate":
            let target = body["opened"] as? Bool == true ? pendingURL : nil
            let sameFile = target != nil && documentURL?.standardizedFileURL == target?.standardizedFileURL
            documentURL = target
            pendingURL = nil
            window.representedURL = documentURL
            replyHandler(["sameFile": sameFile], nil)
        case "save":
            guard let text = body["text"] as? String else { replyHandler(nil, "Missing project data"); return }
            func writeFile(_ url: URL) {
                do {
                    try text.write(to: url, atomically: true, encoding: .utf8)
                    self.documentURL = url
                    self.window.representedURL = url
                    replyHandler(["name": url.lastPathComponent], nil)
                } catch { replyHandler(nil, error.localizedDescription) }
            }
            if body["asNew"] as? Bool != true, let url = documentURL, url.pathExtension.lowercased() == "cstudio" {
                writeFile(url)
            } else {
                let panel = NSSavePanel()
                panel.allowedContentTypes = [Self.projectType]
                panel.isExtensionHidden = false
                panel.nameFieldStringValue = body["suggestedName"] as? String ?? "Untitled.cstudio"
                panel.directoryURL = documentURL?.deletingLastPathComponent()
                panel.canCreateDirectories = true
                panel.beginSheetModal(for: window) { result in
                    guard result == .OK, let url = panel.url else { replyHandler(NSNull(), nil); return }
                    writeFile(url)
                }
            }
        case "draft":
            do {
                if let value = body["value"] as? String {
                    try value.write(to: Self.autosaveFile, atomically: true, encoding: .utf8)
                } else if body["value"] is NSNull, FileManager.default.fileExists(atPath: Self.autosaveFile.path) {
                    try FileManager.default.removeItem(at: Self.autosaveFile)
                }
                replyHandler(true, nil)
            } catch { replyHandler(nil, error.localizedDescription) }
        default:
            replyHandler(nil, "Unknown project operation")
        }
    }

    // ---- 下載（匯出 SVG、PNG、KiCad 網表）----
    func webView(_ webView: WKWebView,
                 decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.shouldPerformDownload ? .download : .allow)
    }
    func webView(_ webView: WKWebView,
                 decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = downloadHandler
    }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = downloadHandler
    }

    // ---- <input type="file">（匯入 .ino）----
    func webView(_ webView: WKWebView,
                 runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.begin { result in
            completionHandler(result == .OK ? panel.urls : nil)
        }
    }

    // ---- alert / confirm ----
    func webView(_ webView: WKWebView,
                 runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
        completionHandler()
    }
    func webView(_ webView: WKWebView,
                 runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }

    // ---- 檔案選單動作（轉呼叫網頁功能）----
    private func js(_ code: String) {
        let guardUI = "if (!document.getElementById('projectDialog').open && !CS.schematic.isOpen() && !CS.pcb.isOpen()) "
        webView.evaluateJavaScript((code.hasPrefix("CS.ui.") || code.hasPrefix("CS.project.") ? "" : guardUI) + code, completionHandler: nil)
    }
    @objc func menuNew(_ sender: Any?)       { js("CS.ui.newProject()") }
    @objc func menuOpen(_ sender: Any?)      { js("CS.ui.openProject()") }
    @objc func menuSave(_ sender: Any?)      { js("CS.ui.saveProject()") }
    @objc func menuSaveAs(_ sender: Any?)    { js("CS.ui.saveProject(true)") }
    @objc func menuImport(_ sender: Any?) { js("document.getElementById('btnImport').click()") }
    @objc func menuExchange(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        js("document.getElementById('\(id)').click()")
    }
    @objc func menuExportSVG(_ sender: Any?) { js("document.getElementById('btnExportSVG').click()") }
    @objc func menuExportPNG(_ sender: Any?) { js("document.getElementById('btnExportPNG').click()") }
    @objc func menuShot(_ sender: Any?)      { js("document.getElementById('btnShot').click()") }
    @objc func menuSchematic(_ sender: Any?) { js("document.getElementById('btnSchematic').click()") }
    @objc func menuTidy(_ sender: Any?)      { js("document.getElementById('btnTidy').click()") }
    @objc func menuRun(_ sender: Any?)       { js("CS.sim.run()") }
    @objc func menuStop(_ sender: Any?)      { js("CS.sim.stop()") }
}

// ---------- 進入點 ----------
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)

let mainMenu = NSMenu()

// App 選單
let appItem = NSMenuItem(); mainMenu.addItem(appItem)
let appMenu = NSMenu()
appMenu.addItem(withTitle: "About Circuit Studio",
                action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
appMenu.addItem(NSMenuItem.separator())
appMenu.addItem(withTitle: "Hide Circuit Studio", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
appMenu.addItem(NSMenuItem.separator())
appMenu.addItem(withTitle: "Quit Circuit Studio", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
appItem.submenu = appMenu

// 檔案選單（快捷鍵透過選單轉送到網頁功能；Cmd+Z/C/V 等留給畫布處理）
let fileItem = NSMenuItem(); mainMenu.addItem(fileItem)
let fileMenu = NSMenu(title: "File")
func fileEntry(_ title: String, _ sel: Selector, _ key: String) {
    let item = NSMenuItem(title: title, action: sel, keyEquivalent: key)
    item.target = delegate
    fileMenu.addItem(item)
}
fileEntry("New Project", #selector(AppDelegate.menuNew(_:)), "n")
fileEntry("Open Project…", #selector(AppDelegate.menuOpen(_:)), "o")
fileEntry("Import…", #selector(AppDelegate.menuImport(_:)), "")
fileEntry("Save", #selector(AppDelegate.menuSave(_:)), "s")
fileEntry("Save As…", #selector(AppDelegate.menuSaveAs(_:)), "s")
fileMenu.items.last?.keyEquivalentModifierMask = [.command, .shift]
fileMenu.addItem(NSMenuItem.separator())
let exchange = NSMenu(title: "Export Design")
for (label, id) in [("KiCad Project…", "outKiProject"), ("KiCad Schematic…", "outSchematic"), ("KiCad Netlist…", "outNetlist"),
                    ("Fritzing…", "outFritzing"), ("Wokwi…", "outWokwi"),
                    ("EasyEDA Standard…", "outEasyeda"), ("Arduino Sketch…", "outIno")] {
    let item = exchange.addItem(withTitle: label, action: #selector(AppDelegate.menuExchange(_:)), keyEquivalent: "")
    item.target = delegate
    item.representedObject = id
}
fileMenu.addItem(withTitle: "Export Design", action: nil, keyEquivalent: "").submenu = exchange
fileEntry("Export SVG", #selector(AppDelegate.menuExportSVG(_:)), "")
fileEntry("Export PNG", #selector(AppDelegate.menuExportPNG(_:)), "")
fileEntry("Capture View", #selector(AppDelegate.menuShot(_:)), "p")
fileMenu.addItem(NSMenuItem.separator())
fileEntry("Schematic / PCB…", #selector(AppDelegate.menuSchematic(_:)), "e")
fileEntry("PCB Layout and Fabrication…", #selector(AppDelegate.menuExchange(_:)), "")
fileMenu.items.last?.representedObject = "outPCB"
fileItem.submenu = fileMenu

// 編排選單
let toolItem = NSMenuItem(); mainMenu.addItem(toolItem)
let toolMenu = NSMenu(title: "Tools")
func toolEntry(_ title: String, _ sel: Selector, _ key: String) {
    let item = NSMenuItem(title: title, action: sel, keyEquivalent: key)
    item.target = delegate
    toolMenu.addItem(item)
}
toolEntry("Tidy Wires", #selector(AppDelegate.menuTidy(_:)), "t")
toolMenu.addItem(NSMenuItem.separator())
toolEntry("Run Simulation", #selector(AppDelegate.menuRun(_:)), "r")
toolEntry("Stop Simulation", #selector(AppDelegate.menuStop(_:)), ".")
toolItem.submenu = toolMenu

// 視窗選單
let winItem = NSMenuItem(); mainMenu.addItem(winItem)
let winMenu = NSMenu(title: "Window")
winMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
winMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
winMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
winItem.submenu = winMenu
app.windowsMenu = winMenu

app.mainMenu = mainMenu
app.run()
