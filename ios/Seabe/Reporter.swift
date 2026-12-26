import FamilyControls
import Foundation

/// Reports what this iPhone saw to Seabe: today so far, and each finished day once
/// more the next morning, which turns it into shares. See docs/reporting.md.
actor Reporter {
    static let shared = Reporter()

    /// A long weekend, in which a closed market can hold up a day.
    private static let closeDays = 4
    private static let mostApps = 12

    private static var store: UserDefaults { .standard }
    private var running: Task<Void, Error>?

    private struct Problem: LocalizedError {
        let errorDescription: String?
        init(_ text: String) { errorDescription = text }
    }

    /// The pot that this iPhone reports to.
    static var pot: Int? { store.object(forKey: "pot") as? Int }

    static func connect(pot: Int, key: String) {
        store.set(pot, forKey: "pot")
        store.set(key, forKey: "key")
        store.set(Day.today.adding(-1).description, forKey: "since")
        store.removeObject(forKey: "closed")
        store.removeObject(forKey: "moving")
    }

    /// Sends everything there is. Whoever asks while it runs waits for the same run.
    func run() async throws {
        if let running { return try await running.value }
        let task = Task { try await self.sendAll() }
        running = task
        defer { running = nil }
        try await task.value
    }

    private func sendAll() async throws {
        guard Self.store.string(forKey: "key") != nil else { return }
        try await follow()
        let today = Day.today
        let since = Self.store.string(forKey: "since") ?? today.description
        for back in stride(from: Self.closeDays, through: 0, by: -1) {
            let day = today.adding(-back)
            var closed = Self.store.dictionary(forKey: "closed") as? [String: String] ?? [:]
            // Dates written this way sort like words.
            if day.description < since || closed[day.description] == today.description { continue }
            try await report(day, today: today, close: back > 0)
            if back > 0 {
                closed[day.description] = today.description
                Self.store.set(closed, forKey: "closed")
            }
        }
    }

    private func report(_ day: Day, today: Day, close: Bool) async throws {
        var seen: [Usage.Seen] = []
        if AuthorizationCenter.shared.authorizationStatus == .approvedWithDataAccess {
            seen = Array(try await Usage.on(day).sorted { $0.count > $1.count }.prefix(Self.mostApps))
        }
        let accounts = Account.all.compactMap { account -> [String: Any]? in
            let tokens = account.tokens(on: day)
            return tokens > 0 ? ["app": account.app, "tokens": tokens] : nil
        }
        if !accounts.isEmpty {
            try await send(accounts, from: "account", day, today: today, close: close && seen.isEmpty)
        }
        if !seen.isEmpty {
            let apps = seen.map { app in
                var one: [String: Any] = ["app": app.name, "minutes": app.minutes.base64EncodedString()]
                one["storeId"] = app.storeId
                return one
            }
            try await send(apps, from: "phone", day, today: today, close: close)
        }
    }

    private func send(_ apps: [[String: Any]], from source: String, _ day: Day, today: Day, close: Bool) async throws {
        let answer = try await post(
            "/api/report",
            ["today": today.description, "date": day.description, "source": source, "apps": apps, "close": close])
        try remember(answer)
    }

    // ---- Dollars that are on their way between two blockchains ----

    private var moving: [String] {
        get { Self.store.stringArray(forKey: "moving") ?? [] }
        set { Self.store.set(newValue, forKey: "moving") }
    }

    private func follow() async throws {
        for transfer in moving {
            let answer = try await post("/api/arrive", ["transfer": transfer])
            if answer.isEmpty { continue }  // still on its way
            moving.removeAll { $0 == transfer }
            try remember(answer)
        }
    }

    private func remember(_ answer: [[String: Any]]) throws {
        for line in answer {
            switch line["type"] as? String {
            case "moving":
                if let transfer = line["transfer"] as? String, !moving.contains(transfer) { moving.append(transfer) }
            case "stopped":
                throw Problem(line["reason"] as? String ?? "Seabe stopped.")
            default:
                break
            }
        }
    }

    /// The answer is one piece of JSON on each line.
    private func post(_ path: String, _ body: [String: Any]) async throws -> [[String: Any]] {
        var request = URLRequest(url: SeabeApp.home.appending(path: path), timeoutInterval: 300)
        request.httpMethod = "POST"
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue("Bearer \(Self.store.string(forKey: "key") ?? "")", forHTTPHeaderField: "authorization")
        let (data, response) = try await URLSession.shared.data(for: request)
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200:
            return try data.split(separator: UInt8(ascii: "\n")).compactMap {
                try JSONSerialization.jsonObject(with: Data($0)) as? [String: Any]
            }
        case 401:
            // Switched off by the person, so there is nothing left to do here.
            for name in ["pot", "key", "since", "closed", "moving"] { Self.store.removeObject(forKey: name) }
            throw Problem("This iPhone was switched off in Seabe.")
        default:
            throw Problem("Seabe didn’t take this iPhone’s report. It will try again.")
        }
    }
}
