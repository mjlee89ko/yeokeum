// MARK: - App/AppIconPicker.swift
import SwiftUI
import UIKit

struct AppIconOption: Identifiable, Hashable {
    let id: String?        // nil = 기본(AppIcon)
    let name: String
    let preview: String    // 미리보기용 이미지 에셋 (아이콘 세트는 Image()로 못 읽어서 별도)

    static let all: [AppIconOption] = [
        .init(id: nil, name: "오렌지", preview: "IconPreviewOrange"),
        .init(id: "AppIconPink", name: "핑크", preview: "IconPreviewPink"),
        .init(id: "AppIconYellow", name: "옐로", preview: "IconPreviewYellow"),
    ]
}

struct AppIconPicker: View {
    @State private var current: String? = UIApplication.shared.alternateIconName
    @State private var error: String?

    var body: some View {
        List {
            Section {
                HStack {
                    ForEach(AppIconOption.all) { option in
                        let selected = option.id == current
                        Button { select(option) } label: {
                            VStack(spacing: 6) {
                                Image(option.preview)
                                    .resizable().scaledToFit()
                                    .frame(width: 72, height: 72)
                                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                                    .overlay {
                                        if selected {
                                            RoundedRectangle(cornerRadius: 19, style: .continuous)
                                                .stroke(yeokeumAccent, lineWidth: 3)
                                                .padding(-4)
                                        }
                                    }
                                Text(option.name).font(.footnote)
                                Text(option.id == nil ? "기본" : " ")
                                    .font(.caption2.bold()).foregroundStyle(yeokeumAccent)
                            }
                            .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.vertical, 10)
            } footer: {
                Text(error ?? "홈 화면과 공유 시트 아이콘이 함께 바뀌어요")
            }
        }
        .navigationTitle("앱 아이콘")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func select(_ option: AppIconOption) {
        guard option.id != current, UIApplication.shared.supportsAlternateIcons else { return }
        UIApplication.shared.setAlternateIconName(option.id) { err in
            Task { @MainActor in
                if let err { error = "바꾸지 못했어요: \(err.localizedDescription)" }
                else { current = option.id; error = nil }
            }
        }
    }
}
