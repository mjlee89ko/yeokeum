// MARK: - App/OnboardingView.swift
// Assets에 mascot.png 를 "Mascot" 이름으로 추가
import SwiftUI

struct OnboardingView: View {
    @AppStorage("didOnboard") private var didOnboard = false
    private let sample = URL(string: "https://www.youtube.com")!

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Image("Mascot")
                    .resizable().scaledToFill()
                    .frame(width: 130, height: 130)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(Color(white: 0.07), lineWidth: 3))
                    .padding(.top, 40)

                Text("공유할 때 엮음이\n맨 앞에 오게 해요")
                    .font(.system(size: 26, weight: .heavy))
                    .multilineTextAlignment(.center)
                    .padding(.top, 16)
                Text("딱 한 번, 10초면 돼요")
                    .font(.subheadline).foregroundStyle(.secondary)
                    .padding(.top, 8).padding(.bottom, 20)

                VStack(spacing: 12) {
                    step(1, "아무 링크에서 공유 누르기", "인스타·유튜브·사파리 어디든")
                    step(2, "앱 줄 끝 ‘더 보기’", "오른쪽으로 끝까지 밀면 있어요")
                    step(3, "‘편집’ → 엮음 ⊕", "즐겨찾기 맨 위로 끌어올리면 끝")
                }

                ShareLink(item: sample) {
                    Text("지금 해보기")
                        .font(.headline).foregroundStyle(.white)
                        .frame(maxWidth: .infinity).padding(.vertical, 15)
                        .background(yeokeumAccent, in: RoundedRectangle(cornerRadius: 12))
                }
                .padding(.top, 18)
                .simultaneousGesture(TapGesture().onEnded { didOnboard = true })

                Button("나중에 할게요") { didOnboard = true }
                    .font(.subheadline).foregroundStyle(.secondary)
                    .padding(.top, 12)
            }
            .padding(.horizontal, 26)
        }
        .background(Color(red: 0xFB / 255, green: 0xFA / 255, blue: 0xF7 / 255).ignoresSafeArea())
    }

    private func step(_ n: Int, _ title: String, _ sub: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Text("\(n)")
                .font(.subheadline.weight(.heavy)).foregroundStyle(.white)
                .frame(width: 28, height: 28)
                .background(yeokeumAccent, in: Circle())
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.headline)
                Text(sub).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
        }
        .padding(14)
        .background(.white, in: RoundedRectangle(cornerRadius: 14))
        .shadow(color: .black.opacity(0.06), radius: 3, y: 1)
    }
}
