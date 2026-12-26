import Foundation

/// A date where the person is, such as 2026-12-26.
struct Day: Comparable, CustomStringConvertible, Sendable {
    let start: Date

    private static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar
    }

    init(_ moment: Date) { start = Self.calendar.startOfDay(for: moment) }

    static var today: Day { Day(.now) }

    func adding(_ days: Int) -> Day {
        Day(Self.calendar.date(byAdding: .day, value: days, to: start)!)
    }

    var interval: DateInterval { DateInterval(start: start, end: adding(1).start) }

    var description: String {
        let parts = Self.calendar.dateComponents([.year, .month, .day], from: start)
        return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
    }

    static func < (a: Day, b: Day) -> Bool { a.start < b.start }
}
