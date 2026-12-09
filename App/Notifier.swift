// MARK: - App/Notifier.swift
import UserNotifications

enum Notifier {
    static func setup() async {
        let c = UNUserNotificationCenter.current()
        guard (try? await c.requestAuthorization(options: [.alert, .sound, .badge])) == true else { return }
        var when = DateComponents(); when.weekday = 1; when.hour = 9   // 매주 일요일 09:00
        let content = UNMutableNotificationContent()
        content.title = "이번 주 엮음이 나왔어요"
        content.body = "한 주 동안 움직인 사건을 브리핑으로 들어보세요."
        content.sound = .default
        try? await c.add(UNNotificationRequest(
            identifier: "weekly", content: content,
            trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: true)))
    }

    static func followUp(issue: String, headline: String) {
        let content = UNMutableNotificationContent()
        content.title = "\(issue) · 새 소식"
        content.body = headline
        content.sound = .default
        UNUserNotificationCenter.current().add(
            UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }
}
