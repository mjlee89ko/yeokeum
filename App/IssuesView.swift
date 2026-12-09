// MARK: - App/IssuesView.swift  (교체)
import SwiftUI
import SwiftData

let yeokeumAccent = Color(red: 0xE8 / 255, green: 0x57 / 255, blue: 0x2A / 255)

struct IssuesView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \Issue.updatedAt, order: .reverse) private var issues: [Issue]

    var body: some View {
        NavigationStack {
            List(issues) { issue in
                NavigationLink {
                    IssueTimelineView(issue: issue)
                } label: {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(issue.title).font(.headline)
                            Text(issue.summary).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                            Text("담은 기사 \(issue.items.count) · 후속 \(issue.followUps.count)")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if issue.unseenCount > 0 {
                            Text("\(issue.unseenCount)")
                                .font(.caption.bold()).foregroundStyle(.white)
                                .padding(.horizontal, 8).padding(.vertical, 3)
                                .background(yeokeumAccent, in: Capsule())
                        }
                    }
                }
            }
            .refreshable { await Tracker.run(context, force: true) }
            .overlay {
                if issues.isEmpty {
                    ContentUnavailableView("아직 묶인 사건이 없어요",
                        systemImage: "point.3.connected.trianglepath.dotted",
                        description: Text("뉴스를 담으면 사건별로 묶여요"))
                }
            }
            .navigationTitle("타임라인")
        }
    }
}
