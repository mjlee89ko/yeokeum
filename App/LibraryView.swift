// MARK: - App/LibraryView.swift
import SwiftUI
import SwiftData

struct LibraryView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \SavedItem.createdAt, order: .reverse) private var items: [SavedItem]
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase
    @State private var query = ""

    var filtered: [SavedItem] {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return items }
        return items.filter {
            $0.title.localizedCaseInsensitiveContains(q) ||
            $0.note.localizedCaseInsensitiveContains(q) ||
            ($0.summary ?? "").localizedCaseInsensitiveContains(q) ||
            $0.tags.contains { $0.localizedCaseInsensitiveContains(q) }
        }
    }

    var body: some View {
        NavigationStack {
            List {
                ForEach(filtered) { item in
                    Button {
                        item.openedAt = .now          // 매거진 '안 본 것' 판단용
                        try? context.save()
                        if let u = URL(string: item.url) { openURL(u) }
                    } label: { ItemRow(item: item) }
                    .buttonStyle(.plain)
                }
                .onDelete { offsets in
                    let targets = offsets.map { filtered[$0] }
                    targets.forEach(context.delete)
                    try? context.save()
                }
            }
            .overlay {
                if items.isEmpty {
                    ContentUnavailableView("아직 담은 게 없어요",
                        systemImage: "tray",
                        description: Text("다른 앱에서 공유 → 엮음을 눌러 보세요"))
                }
            }
            .refreshable { await Enricher.run(context) }
            .searchable(text: $query, prompt: "기억나는 단어로 검색")
            .navigationTitle("저장함")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    NavigationLink { AppIconPicker() } label: { Image(systemName: "gearshape") }
                }
            }
        }
        .task { await Enricher.run(context) }
        .onChange(of: phase) { _, new in
            if new == .active { Task { await Enricher.run(context) } }
        }
    }
}

struct ItemRow: View {
    let item: SavedItem
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.title).font(.headline).lineLimit(2)
            Text("\(item.source) · \(item.createdAt.formatted(.relative(presentation: .named)))")
                .font(.caption).foregroundStyle(.secondary)
            if let s = item.summary, !s.isEmpty {
                Text(s).font(.subheadline).lineLimit(3)
            } else {
                Text("요약 중…").font(.caption).foregroundStyle(.tertiary)
            }
            if !item.note.isEmpty {
                Text("✎ \(item.note)").font(.caption)
            }
            if !item.tags.isEmpty {
                Text(item.tags.map { "#\($0)" }.joined(separator: " "))
                    .font(.caption2).foregroundStyle(.orange)
            }
        }
    }
}
