# 엮음 웹앱 (PWA)

## 1. Supabase 준비 (한 번만)
1. 함수 4개 재배포 (웹에서 부를 수 있게 CORS 추가됨)
   supabase functions deploy summarize
   supabase functions deploy cluster
   supabase functions deploy followups
   supabase functions deploy weekly
2. 비밀값: OPENROUTER_API_KEY, NAVER_CLIENT_ID, NAVER_CLIENT_SECRET
3. config.js 에 SUPABASE_URL, SUPABASE_ANON_KEY 넣기

## 2. Netlify 배포 (무료)
- app.netlify.com/drop 에 web 폴더를 통째로 끌어다 놓기
- Site settings → Change site name → yeokeum (주소: mjlee89ko.github.io/yeokeum)

## 3. 갤럭시 설치
- 크롬(또는 삼성 인터넷)으로 주소 열기 → 메뉴 ⋮ → "앱 설치"
- "홈 화면에 추가"가 아니라 "앱 설치"를 눌러야 공유 메뉴에 엮음이 떠요
- 인스타·유튜브·뉴스에서 공유 → 엮음

## 4. 아이폰 설치 + 공유 단축어
- 사파리로 주소 열기 → 공유 → "홈 화면에 추가"
- 단축어 앱 → + → 이름 "엮음에 담기"
  1) 단축어 정보(ⓘ) → "공유 시트에서 보기" 켜기, 입력 유형: URL, 텍스트
  2) 동작 추가 "URL 인코딩" → 입력: 단축어 입력
  3) 동작 추가 "텍스트": https://mjlee89ko.github.io/yeokeum/?url=[URL 인코딩 결과]
  4) 동작 추가 "URL 열기" → 텍스트
- 이제 어느 앱에서든 공유 → "엮음에 담기"
- 알림은 iOS 16.4 이상 + 홈 화면에 추가한 상태에서만 와요

## 알아둘 점
- 데이터는 그 기기 브라우저에만 저장돼요 (기기 간 동기화 없음, 사이트 데이터 지우면 사라짐)
- 매거진·후속 소식은 앱을 열 때 만들어지고 알림이 떠요. 앱을 안 열어도 오는 진짜 푸시는 서버 예약 작업이 필요해서 다음 단계예요
