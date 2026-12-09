// MARK: - App/MagazineView.swift  (시안 ⑤ 화면)
import SwiftUI
import SwiftData

struct MagazineView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.openURL) private var openURL
    @Query(sort: \Magazine.weekStart, order: .reverse) private var mags: [Magazine]
    @ObservedObject private var narrator = Narrator.shared
    @State private var building = false

    var body: some View {
        NavigationStack {
            Group {
                if let mag = mags.first, let c = mag.content {
                    List {
                        Section {
                            hero(c)
                                .listRowInsets(EdgeInsets())
                                .listRowBackground(Color.clear)
                        } header: {
                            Text(range(mag.weekStart)).textCase(nil)
                        }
                        if !c.issues.isEmpty {
                            Section("이번 주 움직인 사건") {
                                ForEach(c.issues, id: \.self) { i in
                                    VStack(alignment: .leading, spacing: 4) {
                                        HStack {
                                            Text(i.title).font(.headline)
                                            Spacer()
                                            if i.updates > 0 {
                                                Text("+\(i.updates) 후속").font(.caption.bold())
                                                    .foregroundStyle(yeokeumAccent)
                                            }
                                        }
                                        Text(i.blurb).font(.subheadline)
                                    }
                                }
                            }
                        }
                        if !c.revisit.isEmpty {
                            Section("담아두고 안 본 것") {
                                ForEach(c.revisit, id: \.self) { r in
                                    Button {
                                        if let u = URL(string: r.url) { openURL(u) }
                                    } label: {
                                        VStack(alignment: .leading, spacing: 3) {
                                            Text(r.title).font(.headline).foregroundStyle(.primary)
                                            Text("\(r.category) · \(r.line)")
                                                .font(.caption).foregroundStyle(.secondary)
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else {
                    ContentUnavailableView {
                        Label("이번 주 매거진은 일요일 9시에 나와요", systemImage: "book")
                    } actions: {
                        Button(building ? "만드는 중…" : "지금 만들기") {
                            building = true
                            Task { await WeeklyBuilder.run(context, force: true); building = false }
                        }
                        .buttonStyle(.borderedProminent).tint(yeokeumAccent)
                        .disabled(building)
                    }
                }
            }
            .navigationTitle("이번 주 엮음")
        }
    }

    private func hero(_ c: MagazineContent) -> some View {
        let minutes = max(1, Int((Double(c.script.count) / 300).rounded(.up)))
        return HStack(spacing: 12) {
            Button { narrator.toggle(c.script) } label: {
                Image(systemName: narrator.isSpeaking ? "stop.fill" : "play.fill")
                    .font(.title3).foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(yeokeumAccent, in: Circle())
            }
            .buttonStyle(.plain)
            VStack(alignment: .leading, spacing: 2) {
                Text("음성 브리핑 \(minutes)분").font(.headline)
                Text("사건 \(c.issues.count) · 담은 것 \(c.itemCount)개를 한 번에")
                    .font(.caption).opacity(0.7)
            }
            Spacer()
        }
        .foregroundStyle(.white)
        .padding(18)
        .background(Color(red: 0x1E / 255, green: 0x1E / 255, blue: 0x1E / 255),
                    in: RoundedRectangle(cornerRadius: 16))
    }

    private func range(_ start: Date) -> String {
        let end = WeeklyBuilder.calendar.date(byAdding: .day, value: 6, to: start)!
        let f = Date.FormatStyle().month(.defaultDigits).day().locale(Locale(identifier: "ko_KR"))
        return "\(start.formatted(f)) – \(end.formatted(f))"
    }
}
