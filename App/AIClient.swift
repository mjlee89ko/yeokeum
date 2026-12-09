// MARK: - App/AIClient.swift  (앱 타깃만)
import Foundation
import SwiftData

struct Enrichment: Decodable {
    let title: String?
    let summary: String
    let tags: [String]
}

struct ClusterResult: Decodable {
    let match: String?
    let newTitle: String?
    let issueSummary: String
}

private struct ClusterBody: Encodable {
    struct Item: Encodable { let title: String; let summary: String; let tags: [String] }
    struct Ref: Encodable { let key: String; let title: String; let summary: String }
    let item: Item
    let issues: [Ref]
}

enum AIClient {
    static let base = URL(string: "https://tatgqlcgrsmzuzzrvylz.supabase.co/functions/v1/")!
    static let anonKey = "sb_publishable_o53BKo6lx7kZCKzqXwEmBA_aaK8ge_b"   // 공개용 publishable 키
    static var inviteCode: String { UserDefaults(suiteName: "group.com.yeokeum.shared")?.string(forKey: "inviteCode") ?? "" }

    static func post<B: Encodable, R: Decodable>(_ fn: String, _ body: B) async throws -> R {
        var req = URLRequest(url: base.appendingPathComponent(fn))
        req.httpMethod = "POST"
        req.timeoutInterval = 30
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(anonKey)", forHTTPHeaderField: "Authorization")
        req.setValue(anonKey, forHTTPHeaderField: "apikey")
        req.setValue(inviteCode, forHTTPHeaderField: "x-yeokeum-code")
        req.httpBody = try JSONEncoder().encode(body)
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard (resp as? HTTPURLResponse)?.statusCode == 200 else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(R.self, from: data)
    }

    static func enrich(url: String, note: String) async throws -> Enrichment {
        try await post("summarize", ["url": url, "note": note])
    }

    static func cluster(item: SavedItem, issues: [Issue]) async throws -> ClusterResult {
        let body = ClusterBody(
            item: .init(title: item.title, summary: item.summary ?? "", tags: item.tags),
            issues: issues.map { .init(key: $0.key, title: $0.title, summary: $0.summary) }
        )
        return try await post("cluster", body)
    }
}

@MainActor
enum Enricher {
    private static var running = false

    static func run(_ context: ModelContext) async {
        guard !running else { return }
        running = true
        defer { running = false }
        await summarize(context)
        await cluster(context)
        await Tracker.run(context)   // 후속 보도
    }

    // 1) 요약·태그 채우기
    private static func summarize(_ context: ModelContext) async {
        let pending = (try? context.fetch(
            FetchDescriptor<SavedItem>(predicate: #Predicate { $0.summary == nil })
        )) ?? []
        for item in pending {
            guard let e = try? await AIClient.enrich(url: item.url, note: item.note) else { continue }
            if item.title == item.url, let t = e.title, !t.isEmpty { item.title = t }
            item.summary = e.summary
            item.tags = e.tags
            try? context.save()
        }
    }

    // 2) 뉴스만 사건으로 묶기 (오래된 것부터 순서대로)
    private static func cluster(_ context: ModelContext) async {
        let pending = (try? context.fetch(
            FetchDescriptor<SavedItem>(
                predicate: #Predicate { $0.summary != nil && $0.clustered == false },
                sortBy: [SortDescriptor(\.createdAt)]
            )
        )) ?? []

        for item in pending {
            guard item.tags.contains("뉴스") else {
                item.clustered = true      // 뉴스 아닌 건 묶지 않고 통과
                continue
            }
            var recent = FetchDescriptor<Issue>(sortBy: [SortDescriptor(\.updatedAt, order: .reverse)])
            recent.fetchLimit = 30
            let issues = (try? context.fetch(recent)) ?? []

            guard let r = try? await AIClient.cluster(item: item, issues: issues) else { continue }

            let issue: Issue
            if let key = r.match, let found = issues.first(where: { $0.key == key }) {
                issue = found
            } else {
                issue = Issue(title: r.newTitle ?? item.title, summary: r.issueSummary)
                context.insert(issue)
            }
            issue.summary = r.issueSummary
            issue.updatedAt = .now
            item.issue = issue
            item.clustered = true
            try? context.save()
        }
        try? context.save()
    }
}


// MARK: - 후속 보도
struct FollowUpResponse: Decodable {
    struct Article: Decodable { let title: String; let url: String; let summary: String; let publishedAt: String }
    struct Result: Decodable { let key: String; let query: String?; let articles: [Article] }
    let results: [Result]
}

private struct FollowUpBody: Encodable {
    struct Ref: Encodable {
        let key: String; let title: String; let summary: String
        let query: String?; let since: String; let known: [String]
    }
    let issues: [Ref]
}

extension AIClient {
    static func followups(_ issues: [Issue]) async throws -> FollowUpResponse {
        let body = FollowUpBody(issues: issues.map {
            FollowUpBody.Ref(
                key: $0.key, title: $0.title, summary: $0.summary, query: $0.query,
                since: ($0.lastCheckedAt ?? $0.createdAt).ISO8601Format(),
                known: $0.items.map(\.url) + $0.followUps.map(\.url)
            )
        })
        return try await post("followups", body)
    }
}


// MARK: - App/AIClient+Weekly.swift
struct WeeklyResponse: Decodable {
    struct I: Decodable { let key: String; let blurb: String }
    struct R: Decodable { let url: String; let line: String }
    let issues: [I]; let revisit: [R]; let script: String
}

struct WeeklyBody: Encodable {
    struct I: Encodable { let key: String; let title: String; let summary: String; let updates: [String] }
    struct R: Encodable { let url: String; let title: String; let summary: String; let tags: [String] }
    let issues: [I]; let revisit: [R]
}

extension AIClient {
    static func weekly(_ body: WeeklyBody) async throws -> WeeklyResponse {
        try await post("weekly", body)
    }
}
