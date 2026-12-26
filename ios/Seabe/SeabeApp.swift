import BackgroundTasks
import SwiftUI

/// Shows Seabe's website, and lets it switch on the counting on this iPhone.
@main
struct SeabeApp: App {
    @Environment(\.scenePhase) private var phase
    @State private var phone = Phone()

    static let home = URL(string: "https://seabe-psi.vercel.app")!
    static let hourly = "app.seabe.hourly"

    var body: some Scene {
        WindowGroup {
            Page(phone: phone)
                .ignoresSafeArea(.container, edges: .bottom)
                .sheet(item: $phone.signingIn) { account in
                    SignIn(account: account) { phone.refresh() }
                }
        }
        .onChange(of: phase) {
            switch phase {
            case .active: phone.cameBack()
            case .background: Self.schedule()
            default: break
            }
        }
        .backgroundTask(.appRefresh(Self.hourly)) {
            Self.schedule()
            // If it fails, the next hour sends the same numbers again.
            try? await Reporter.shared.run()
        }
    }

    /// Asks iOS for the next report. iOS decides the exact moment.
    private static func schedule() {
        guard Reporter.pot != nil else { return }
        let request = BGAppRefreshTaskRequest(identifier: hourly)
        request.earliestBeginDate = .now + 60 * 60
        try? BGTaskScheduler.shared.submit(request)
    }
}
