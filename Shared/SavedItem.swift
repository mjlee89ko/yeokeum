// MARK: - Shared/SavedItem.swift  (앱 + Share Extension 둘 다 타깃에 포함)
import Foundation
import SwiftData
import LinkPresentation

@Model
final class SavedItem {
    var url: String
    var title: String
    var source: String
    var note: String
    var summary: String?
    var tags: [String] = []
    var createdAt: Date = Date.now
    var openedAt: Date?
    var issue: Issue?
    var clustered: Bool = false

    init(url: String, title: String, note: String = "") {
        self.url = url
        self.title = title
        self.source = SavedItem.detectSource(url)
        self.note = note
    }

    // 호스트 기준 매칭 (box.com 이 X 로 잡히는 문제 방지)
    static func detectSource(_ url: String) -> String {
        guard let host = URL(string: url)?.host()?.lowercased() else { return "웹" }
        let map: [(String, String)] = [
            ("instagram.com", "인스타"), ("youtube.com", "유튜브"), ("youtu.be", "유튜브"),
            ("x.com", "X"), ("twitter.com", "X"),
            ("threads.net", "스레드"), ("threads.com", "스레드"),
            ("naver.com", "네이버"), ("naver.me", "네이버")
        ]
        return map.first { host == $0.0 || host.hasSuffix("." + $0.0) }?.1 ?? "웹"
    }

    // 공유 시점에 페이지 제목 가져오기 (실패하면 nil → URL로 대체)
    static func fetchTitle(_ urlString: String) async -> String? {
        guard let url = URL(string: urlString) else { return nil }
        let provider = LPMetadataProvider()
        provider.timeout = 4
        return try? await provider.startFetchingMetadata(for: url).title
    }
}

enum Store {
    static let appGroup = "group.com.yeokeum.shared"
    static let container: ModelContainer = {
        let config = ModelConfiguration(groupContainer: .identifier(appGroup))
        do {
            return try ModelContainer(for: SavedItem.self, Issue.self, FollowUp.self, Magazine.self, configurations: config)
        } catch {
            fatalError("ModelContainer 생성 실패 (App Group 설정 확인): \(error)")
        }
    }()
}
