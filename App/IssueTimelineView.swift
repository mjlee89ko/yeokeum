// MARK: - App/IssueTimelineView.swift
import SwiftUI
import SwiftData

enum TimelineEntry: Identifiable {
    case saved(SavedItem)
    case followUp(FollowUp)

    var id: PersistentIdentifier {
        switch self {
        case .saved(let s): s.persistentModelID
        case .followUp(let f): f.persistentModelID
        }
    }
    var date: Date {
        switch self { case .saved(let s): s.createdAt; case .followUp(let f): f.publishedAt }
    }
    var title: String {
        switch self { case .saved(let s): s.title; case .followUp(let f): f.title }
    }
    var summary: String {
        switch self { case .saved(let s): s.summary ?? ""; case .followUp(let f): f.summary }
    }
    var url: String {
        switch self { case .saved(let s): s.url; case .followUp(let f): f.url }
    }
    var isMine: Bool { if case .saved = self { true } else { false } }
    var isNew: Bool { if case .followUp(let f) = self { !f.seen } else { false } }
}

struct IssueTimelineView: View {
    let issue: Issue
    @Environment(\.modelContext) private var context

    private var entries: [TimelineEntry] {
        (issue.items.map(TimelineEntry.saved) + issue.followUps.map(TimelineEntry.followUp))
            .sorted { $0.date > $1.date }   // 최신이 위
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text(issue.summary)
                    .font(.subheadline).foregroundStyle(.secondary)
                    .padding(.bottom, 20)
                ForEach(entries) { e in
                    TimelineRow(entry: e, isLast: e.id == entries.last?.id)
                }
            }
            .padding()
        }
        .navigationTitle(issue.title)
        .navigationBarTitleDisplayMode(.inline)
        .onDisappear {
            issue.followUps.forEach { $0.seen = true }   // 보고 나가면 읽음 처리
            try? context.save()
        }
    }
}

struct TimelineRow: View {
    let entry: TimelineEntry
    let isLast: Bool

    private var dotColor: Color { entry.isMine ? .primary : yeokeumAccent }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(spacing: 0) {
                Circle().fill(dotColor).frame(width: 12, height: 12).padding(.top, 4)
                if !isLast {
                    Rectangle().fill(Color.secondary.opacity(0.3))
                        .frame(width: 2).frame(maxHeight: .infinity)
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(entry.date.formatted(.dateTime.month().day().hour().minute()))
                        .font(.caption).foregroundStyle(.secondary)
                    Text(entry.isMine ? "내가 담음" : "후속 보도")
                        .font(.caption2.bold())
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background(dotColor.opacity(0.12), in: Capsule())
                    if entry.isNew {
                        Text("NEW").font(.caption2.bold()).foregroundStyle(yeokeumAccent)
                    }
                }
                if let u = URL(string: entry.url) {
                    Link(destination: u) {
                        Text(entry.title).font(.headline).foregroundStyle(.primary)
                            .multilineTextAlignment(.leading)
                    }
                } else {
                    Text(entry.title).font(.headline)
                }
                if !entry.summary.isEmpty {
                    Text(entry.summary).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            .padding(.bottom, 24)
        }
    }
}
