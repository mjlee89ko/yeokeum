// MARK: - App/WeeklyBuilder.swift
import Foundation
import SwiftData

@MainActor
enum WeeklyBuilder {
    static var calendar: Calendar {
        var c = Calendar(identifier: .iso8601)   // 월요일 시작
        c.timeZone = .current
        return c
    }
    static var weekStart: Date { calendar.dateInterval(of: .weekOfYear, for: .now)!.start }
    static var publishAt: Date { calendar.date(byAdding: .hour, value: 6 * 24 + 9, to: weekStart)! } // 일 09:00

    static func run(_ context: ModelContext, force: Bool = false) async {
        let start = weekStart
        guard force || Date.now >= publishAt else { return }
        let exists = (try? context.fetchCount(
            FetchDescriptor<Magazine>(predicate: #Predicate { $0.weekStart == start }))) ?? 0
        guard force || exists == 0 else { return }

        let issues = ((try? context.fetch(FetchDescriptor<Issue>())) ?? []).filter { $0.updatedAt >= start }
        let weekItems = ((try? context.fetch(FetchDescriptor<SavedItem>(
            predicate: #Predicate { $0.createdAt >= start }))) ?? [])
        let unopened = weekItems
            .filter { $0.openedAt == nil && !$0.tags.contains("뉴스") && $0.summary != nil }
            .prefix(5)

        func updates(_ i: Issue) -> [FollowUp] { i.followUps.filter { $0.publishedAt >= start } }

        let body = WeeklyBody(
            issues: issues.map { .init(key: $0.key, title: $0.title, summary: $0.summary,
                                       updates: updates($0).map(\.title)) },
            revisit: unopened.map { .init(url: $0.url, title: $0.title,
                                          summary: $0.summary ?? "", tags: $0.tags) }
        )
        guard let res = try? await AIClient.weekly(body) else { return }

        let content = MagazineContent(
            issues: res.issues.compactMap { b in
                issues.first { $0.key == b.key }.map {
                    .init(key: $0.key, title: $0.title, blurb: b.blurb, updates: updates($0).count)
                }
            },
            revisit: res.revisit.compactMap { r in
                unopened.first { $0.url == r.url }.map {
                    .init(url: $0.url, title: $0.title, line: r.line, category: $0.tags.first ?? "웹")
                }
            },
            script: res.script,
            itemCount: weekItems.count
        )
        if force {
            try? context.delete(model: Magazine.self, where: #Predicate { $0.weekStart == start })
        }
        context.insert(Magazine(weekStart: start, content: content))
        try? context.save()
    }
}
