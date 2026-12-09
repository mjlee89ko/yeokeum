// MARK: - Shared/Magazine.swift  (두 타깃 모두, Store에 Magazine.self 추가)
import Foundation
import SwiftData

struct MagazineContent: Codable {
    struct IssueBlurb: Codable, Hashable { let key: String; let title: String; let blurb: String; let updates: Int }
    struct Revisit: Codable, Hashable { let url: String; let title: String; let line: String; let category: String }
    var issues: [IssueBlurb]
    var revisit: [Revisit]
    var script: String
    var itemCount: Int
}

@Model
final class Magazine {
    var weekStart: Date
    var data: Data
    var createdAt: Date = Date.now
    init(weekStart: Date, content: MagazineContent) {
        self.weekStart = weekStart
        self.data = (try? JSONEncoder().encode(content)) ?? Data()
    }
    var content: MagazineContent? { try? JSONDecoder().decode(MagazineContent.self, from: data) }
}
