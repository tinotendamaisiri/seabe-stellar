import DeviceActivity
import Foundation

/// How long each app and website was used, as Screen Time recorded it.
enum Usage {
    /// One app or site, with a bit for each minute of the day.
    struct Seen {
        let name: String
        let storeId: String?
        var minutes = Data(count: 1440 / 8)
        var count = 0

        /// Marks a minute, the lowest bit of each byte first.
        mutating func mark(_ minute: Int) {
            guard (0..<1440).contains(minute) else { return }
            minutes[minute / 8] |= 1 << (minute % 8)
            count += 1
        }
    }

    /// Screen Time says how long an app was used in each hour, not in which minutes.
    /// So the apps of an hour are laid one after another from its start, and the
    /// websites from its end. Two apps of one company then never share a minute. An
    /// hour that isn't over is left out, because its minutes would still move.
    static func on(_ day: Day) async throws -> [Seen] {
        let filter = DeviceActivityFilter(segment: .hourly(during: day.interval), devices: .init([.iPhone, .iPad]))
        var all: [String: Seen] = [:]
        for try await data in DeviceActivityData.activityData(filteredBy: filter, using: .live) {
            for await segment in data.activitySegments where segment.dateInterval.end <= .now {
                var apps: [String: (name: String, time: TimeInterval)] = [:]
                var sites: [String: TimeInterval] = [:]
                for await category in segment.categories {
                    for await used in category.applications {
                        guard let id = used.application.bundleIdentifier, id != Bundle.main.bundleIdentifier else { continue }
                        apps[id] = (used.application.localizedDisplayName ?? id, used.totalActivityDuration)
                    }
                    for await used in category.webDomains {
                        if let domain = used.webDomain.domain { sites[domain] = used.totalActivityDuration }
                    }
                }
                let hour = Int(segment.dateInterval.start.timeIntervalSince(day.start) / 60)
                var next = 0
                for (id, app) in apps.sorted(by: { $0.key < $1.key }) {
                    for _ in 0..<minutes(app.time) where next < 60 {
                        all[id, default: Seen(name: app.name, storeId: id)].mark(hour + next)
                        next += 1
                    }
                }
                var last = 59
                for (domain, time) in sites.sorted(by: { $0.key < $1.key }) {
                    for _ in 0..<minutes(time) where last >= 0 {
                        all["site:" + domain, default: Seen(name: domain, storeId: nil)].mark(hour + last)
                        last -= 1
                    }
                }
            }
        }
        return Array(all.values)
    }

    private static func minutes(_ time: TimeInterval) -> Int { Int((time / 60).rounded()) }
}
