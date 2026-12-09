// MARK: - Shared/Issue.swift  (앱 + Share Extension 둘 다 타깃에 포함)
import Foundation
import SwiftData

@Model
final class Issue {
    var key: String = UUID().uuidString
    var title: String
    var summary: String
    var createdAt: Date = Date.now
    var updatedAt: Date = Date.now
    @Relationship(deleteRule: .nullify, inverse: \SavedItem.issue)
    var items: [SavedItem] = []
    var query: String?
    var lastCheckedAt: Date?
    @Relationship(deleteRule: .cascade, inverse: \FollowUp.issue)
    var followUps: [FollowUp] = []
    var unseenCount: Int { followUps.filter { !$0.seen }.count }

    init(title: String, summary: String) {
        self.title = title
        self.summary = summary
    }
}
