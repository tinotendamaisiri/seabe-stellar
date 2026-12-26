import SwiftUI
import WebKit

/// Seabe's website.
struct Page: UIViewRepresentable {
    let phone: Phone

    func makeUIView(context: Context) -> WKWebView { phone.web }
    func updateUIView(_ web: WKWebView, context: Context) {}
}
