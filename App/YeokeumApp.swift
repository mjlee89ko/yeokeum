// MARK: - App/YeokeumApp.swift
import SwiftUI
import SwiftData
import BackgroundTasks

enum BG {
    static let id = "com.yeokeum.refresh"
    static func schedule() {
        let r = BGAppRefreshTaskRequest(identifier: id)
        r.earliestBeginDate = .now.addingTimeInterval(3 * 3_600)
        try? BGTaskScheduler.shared.submit(r)
    }
    @MainActor static func refresh() async {
        let ctx = Store.container.mainContext
        await Enricher.run(ctx)        // 요약 → 묶기 → 후속 보도(알림)
        await WeeklyBuilder.run(ctx)   // 일요일 9시 이후면 매거진 생성
    }
}

@main
struct YeokeumApp: App {
    @AppStorage("didOnboard") private var didOnboard = false

    var body: some Scene {
        WindowGroup {
            TabView {
                LibraryView().tabItem { Label("저장함", systemImage: "tray.full") }
                IssuesView().tabItem { Label("타임라인", systemImage: "timeline.selection") }
                MagazineView().tabItem { Label("매거진", systemImage: "book") }
            }
            .tint(yeokeumAccent)
            .fullScreenCover(isPresented: .constant(!didOnboard)) { OnboardingView() }
            .task {
                await Notifier.setup()
                BG.schedule()
                await BG.refresh()
            }
        }
        .modelContainer(Store.container)
        .backgroundTask(.appRefresh(BG.id)) {
            BG.schedule()
            await BG.refresh()
        }
    }
}

// Info.plist (앱 타깃)
//   BGTaskSchedulerPermittedIdentifiers = [com.yeokeum.refresh]
//   Signing & Capabilities → Background Modes → Background fetch 체크
