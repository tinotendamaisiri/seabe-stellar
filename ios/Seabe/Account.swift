import SwiftUI
import WebKit

/// An AI account whose tokens can be counted, on the maker's own website where the
/// person signed in themselves. The sign-in stays in this iPhone's web view, the
/// chats are counted there, and only a number for each day comes out.
struct Account: Identifiable, Sendable {
    let app: String
    let site: String
    var id: String { app }

    /// The accounts that browser/accounts.js knows how to count.
    static let all = [
        Account(app: "Claude", site: "claude.ai"),
        Account(app: "ChatGPT", site: "chatgpt.com"),
    ]

    private static var store: UserDefaults { .standard }

    var isConnected: Bool { Self.store.bool(forKey: "connected \(app)") }

    func tokens(on day: Day) -> Int { Self.store.integer(forKey: "tokens \(day) \(app)") }

    /// A day's number only goes up, even if a chat was deleted since.
    private func keep(_ tokens: Int, on day: Day) {
        if tokens > self.tokens(on: day) { Self.store.set(tokens, forKey: "tokens \(day) \(app)") }
    }

    /// Counts on the page that is open. False if nobody is signed in there.
    @MainActor
    func count(in web: WKWebView) async -> Bool {
        guard web.url?.scheme == "https", web.url?.host() == site else { return false }
        let today = Day.today
        let yesterday = today.adding(-1)
        let starts = [yesterday, today].map { $0.start.timeIntervalSince1970 * 1000 }
        // It runs apart from the page's own scripts, which can't see it.
        let found = try? await web.callAsyncJavaScript(
            Self.script + "\nreturn (await seabeAccount(starts))?.tokens;",
            arguments: ["starts": starts], in: nil, contentWorld: .defaultClient)
        guard let tokens = (found as? [NSNumber])?.map(\.intValue), tokens.count == 2 else { return false }
        keep(tokens[0], on: yesterday)
        keep(tokens[1], on: today)
        Self.store.set(true, forKey: "connected \(app)")
        return true
    }

    /// The same script as in the browser add-on.
    private static let script = ["count", "accounts"].map { name in
        try! String(contentsOf: Bundle.main.url(forResource: name, withExtension: "js")!, encoding: .utf8)
    }.joined(separator: "\n")
}

/// Counts an account that is signed in already, on a page that nobody sees.
@MainActor
final class Counter {
    private let account: Account
    private let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1))

    init(account: Account, near visible: UIView) {
        self.account = account
        web.isHidden = true
        visible.addSubview(web)
        web.load(URLRequest(url: URL(string: "https://\(account.site)")!))
    }

    func run() async {
        for _ in 0..<5 {
            try? await Task.sleep(for: .seconds(4))
            if await account.count(in: web) { break }
        }
        web.removeFromSuperview()
    }
}

/// The AI maker's own sign-in page. Seabe never sees the password. Once the person
/// is signed in, the tokens are counted and this closes.
struct SignIn: View {
    let account: Account
    let onDone: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var web = WKWebView()

    var body: some View {
        NavigationStack {
            Site(web: web)
                .safeAreaInset(edge: .top) {
                    Text(
                        "You are on \(web.url?.host() ?? account.site). Sign in there as you always do. Seabe never sees your password. It counts your chats on this iPhone and keeps only the number for \(account.app)."
                    )
                    .font(.footnote)
                    .padding()
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(.background)
                }
                .toolbar { Button("Close") { dismiss() } }
                .navigationTitle(account.app)
                .navigationBarTitleDisplayMode(.inline)
        }
        .task {
            web.load(URLRequest(url: URL(string: "https://\(account.site)")!))
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(4))
                if await account.count(in: web) {
                    onDone()
                    dismiss()
                    return
                }
            }
        }
    }

    private struct Site: UIViewRepresentable {
        let web: WKWebView
        func makeUIView(context: Context) -> WKWebView { web }
        func updateUIView(_ web: WKWebView, context: Context) {}
    }
}
