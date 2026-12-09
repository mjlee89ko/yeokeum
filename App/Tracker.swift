// MARK: - App/Tracker.swift
import Foundation
import SwiftData

@MainActor
enum Tracker {
    // 최근 30일 안에 움직인 사건만, 6시간에 한 번 (force면 바로)
    static func run(_ context: ModelContext, force: Bool = false) async {
        let cutoff = Date.now.addingTimeInterval(-30 * 86_400)
        let stale = force ? Date.now : Date.now.addingTimeInterval(-6 * 3_600)
        let recent = (try? context.fetch(
            FetchDescriptor<Issue>(predicate: #Predicate { $0.updatedAt > cutoff })
        )) ?? []
        let due = Array(recent.filter { ($0.lastCheckedAt ?? .distantPast) < stale }.prefix(10))
        guard !due.isEmpty, let res = try? await AIClient.followups(due) else { return }

        for r in res.results {
            guard let issue = due.first(where: { $0.key == r.key }) else { continue }
            issue.query = r.query ?? issue.query
            issue.lastCheckedAt = .now
            for a in r.articles {
                let date = (try? Date(a.publishedAt, strategy: .iso8601)) ?? .now
                let f = FollowUp(title: a.title, url: a.url, summary: a.summary, publishedAt: date)
                context.insert(f)
                f.issue = issue
            }
            if let first = r.articles.first { Notifier.followUp(issue: issue.title, headline: first.title) }
            if !r.articles.isEmpty { issue.updatedAt = .now }
        }
        try? context.save()
    }
}
