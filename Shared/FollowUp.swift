// MARK: - Shared/FollowUp.swift  (앱 + Share Extension 둘 다)
import Foundation
import SwiftData

@Model
final class FollowUp {
    var title: String
    var url: String
    var summary: String
    var publishedAt: Date
    var seen: Bool = false
    var issue: Issue?

    init(title: String, url: String, summary: String, publishedAt: Date) {
        self.title = title
        self.url = url
        self.summary = summary
        self.publishedAt = publishedAt
    }
}
