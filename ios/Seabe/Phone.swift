import FamilyControls
import Observation
import WebKit

/// What the website can ask this iPhone. It never gets the usage itself. The page
/// sees the same `SeabePhone` as on Android; see web/src/lib/phone.ts.
@MainActor
@Observable
final class Phone: NSObject {
    /// The account whose sign-in page is open.
    var signingIn: Account?

    @ObservationIgnored let web: WKWebView
    @ObservationIgnored private var counters: [Counter] = []

    override init() {
        web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        super.init()
        web.configuration.userContentController.add(self, name: "seabe")
        web.navigationDelegate = self
        web.allowsBackForwardNavigationGestures = true
        refresh()
        web.load(URLRequest(url: SeabeApp.home))
    }

    /// The person opened Seabe, perhaps coming back from Settings.
    func cameBack() {
        refresh()
        guard counters.isEmpty else { return }
        counters = Account.all.filter(\.isConnected).map { Counter(account: $0, near: web) }
        Task {
            for counter in counters { await counter.run() }
            counters = []
        }
    }

    /// Tells the page how things stand now, and the pages it opens after this.
    func refresh() {
        let accounts = Dictionary(uniqueKeysWithValues: Account.all.map { ($0.app, $0.isConnected) })
        let state: [String: Any] = [
            "allowed": AuthorizationCenter.shared.authorizationStatus == .approvedWithDataAccess,
            "pot": Reporter.pot ?? -1,
            "accounts": accounts,
        ]
        let json = String(decoding: try! JSONSerialization.data(withJSONObject: state), as: UTF8.self)
        let script = """
            if (location.origin === "\(SeabeApp.home.absoluteString)") {
              const state = \(json);
              const ask = (what, more) => webkit.messageHandlers.seabe.postMessage({ what, ...more });
              window.SeabePhone = {
                kind: "iPhone",
                isAllowed: () => state.allowed,
                openSettings: () => ask("allow"),
                isCounting: () => true,
                openCounter: () => {},
                isConnected: (pot) => state.pot === pot,
                connect: (pot, key) => { state.pot = pot; ask("connect", { pot, key }); },
                report: () => ask("report"),
                accounts: () => JSON.stringify(state.accounts),
                openAccount: (app) => ask("account", { app }),
              };
              window.dispatchEvent(new Event("seabe-phone"));
            }
            """
        let scripts = web.configuration.userContentController
        scripts.removeAllUserScripts()
        scripts.addUserScript(
            WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // In braces, because the names in it are there already from last time.
        web.evaluateJavaScript("{ \(script) }")
    }

    private func allow() async {
        do {
            try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
            if AuthorizationCenter.shared.authorizationStatus != .approvedWithDataAccess {
                tell("iOS didn’t give Seabe access to your app names. It needs iOS 26.4 or later.")
            }
        } catch {
            tell(error.localizedDescription)
        }
        refresh()
    }

    private func report() async {
        do {
            try await Reporter.shared.run()
            tell("")
        } catch {
            tell(error.localizedDescription)
        }
    }

    /// Says that a report was sent, or what went wrong.
    private func tell(_ problem: String) {
        web.callAsyncJavaScript(
            "window.dispatchEvent(new CustomEvent('seabe-reported', { detail: problem }))",
            arguments: ["problem": problem], in: nil, in: .page)
    }
}

extension Phone: WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let from = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, from.protocol == "https", from.host == SeabeApp.home.host(),
            let body = message.body as? [String: Any]
        else { return }
        switch body["what"] as? String {
        case "allow":
            Task { await allow() }
        case "connect":
            guard let pot = body["pot"] as? Int, let key = body["key"] as? String else { return }
            Reporter.connect(pot: pot, key: key)
        case "report":
            Task { await report() }
        case "account":
            signingIn = Account.all.first { $0.app == body["app"] as? String }
        default:
            break
        }
    }
}

extension Phone: WKNavigationDelegate {
    /// Every other site opens in the browser, so it can't reach this iPhone.
    func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let to = action.request.url else { return .cancel }
        if to.host() == SeabeApp.home.host() && action.targetFrame != nil { return .allow }
        if action.navigationType == .linkActivated { await UIApplication.shared.open(to) }
        return .cancel
    }
}
