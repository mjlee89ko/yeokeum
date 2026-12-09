// MARK: - ShareExtension/ShareViewController.swift
import UIKit
import SwiftUI
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        Task {
            let url = await extractURL() ?? ""
            let sheet = ShareSheet(url: url) { [weak self] in
                self?.extensionContext?.completeRequest(returningItems: nil)
            }
            let host = UIHostingController(rootView: sheet.modelContainer(Store.container))
            addChild(host)
            host.view.frame = view.bounds
            host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(host.view)
            host.didMove(toParent: self)
        }
    }

    private func extractURL() async -> String? {
        guard let item = extensionContext?.inputItems.first as? NSExtensionItem,
              let providers = item.attachments else { return nil }
        for p in providers {
            if p.hasItemConformingToTypeIdentifier(UTType.url.identifier),
               let u = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
                return u.absoluteString
            }
            if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
               let t = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String,
               let found = Self.firstURL(in: t) {
                return found
            }
        }
        return nil
    }

    // 줄바꿈·한글 문장 속 링크도 잡도록 NSDataDetector 사용
    static func firstURL(in text: String) -> String? {
        let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
        let range = NSRange(text.startIndex..., in: text)
        return detector?.firstMatch(in: text, range: range)?.url?.absoluteString
    }
}

struct ShareSheet: View {
    let url: String
    let done: () -> Void
    @Environment(\.modelContext) private var context
    @State private var note = ""
    @State private var saving = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("엮음에 담아요").font(.title3.bold())
            Text(url.isEmpty ? "링크를 찾지 못했어요" : url)
                .font(.footnote).foregroundStyle(.secondary).lineLimit(2)
            TextField("왜 담았나요? (선택)", text: $note)
                .textFieldStyle(.roundedBorder)
            Button {
                saving = true
                Task {
                    let title = await SavedItem.fetchTitle(url) ?? url
                    context.insert(SavedItem(url: url, title: title, note: note))
                    try? context.save()
                    // TODO: 서버로 보내 AI 요약·태그 채우기
                    done()
                }
            } label: {
                Group {
                    if saving { ProgressView() } else { Text("완료") }
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(.black)
            .disabled(url.isEmpty || saving)
        }
        .padding(24)
    }
}

// Info.plist (ShareExtension) > NSExtension > NSExtensionAttributes > NSExtensionActivationRule:
//   NSExtensionActivationSupportsWebURLWithMaxCount = 1
//   NSExtensionActivationSupportsText = YES
// Signing & Capabilities: 앱·Share Extension 두 타깃 모두 App Groups → group.com.yeokeum.shared
