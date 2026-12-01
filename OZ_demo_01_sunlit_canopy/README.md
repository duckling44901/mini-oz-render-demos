# MINI OZ

웹 브라우저에서 만나는 순백의 소규모 3D 가상 광장. (HTML + Three.js + Supabase Realtime)

## 조작

| 동작 | PC | 모바일 |
| --- | --- | --- |
| 시점 회전 (좌우·위아래) | 화면 드래그 (Q/R 키로도 회전) | 한 손가락 드래그 |
| 이동 | 클릭한 곳으로 비행 / WASD·방향키 | 탭 / 조이스틱 |
| 상승·하강 | Space / Shift(또는 C) | ▲▼ 버튼 |
| 줌 | 마우스 휠 | — |
| 채팅 | Enter | 입력창 |

월드는 수면을 기준으로 위(하늘 정원·구름 전망대)와 아래(수면 아래 라운지·타워 뿌리)로 이어진 3D 공간이에요.

## 아바타 (API 커스텀)

아바타는 JSON 스펙 하나로 정의되고(`avatar.js`), 브라우저가 3D 캐릭터로 조립해요.

```json
{ "style": "anime", "body": "tall", "species": "human", "head": "round", "ears": "auto",
  "eyes": "sparkle", "mouth": "smile", "top": "cape", "hat": "none", "faceAcc": "none", "extras": ["star"],
  "bodyColor": "#b9a7f5", "outfitColor": "#3b6fd8", "accentColor": "#fae587" }
```

| 항목 | 값 |
| --- | --- |
| style (스타일) | `chibi` 치비 툰 · `flat` 플랫 · `anime` 아니메 · `pixel` 8비트 |
| body (체형) | `chibi` 2등신 · `normal` 4등신 · `tall` 롱다리(6~7등신) |
| 파츠 | 종족 14 · 머리 3 · 귀 10 · 눈 7 · 입 6 · 상의 7 · 모자 7 · 얼굴 소품 5 · 장식 10(최대 4개) · 색 3개 |

- **AI 생성**: 꾸미기 화면에 설명을 적으면 `supabase/functions/avatar-gen`이 스펙을 만들어요.
  AI 키가 없거나 호출이 실패하면 브라우저의 키워드 생성기로 자동 대체돼요(이유는 화면에 표시).
- **직접 API로 만들기**: `POST https://<프로젝트>.supabase.co/functions/v1/avatar-gen` `{ "prompt": "..." }` → `{ "spec": {...}, "provider": "gemini" }`
- 꾸미기 화면의 "아바타 JSON" 칸에서 스펙을 복사·붙여넣기해서 바로 적용할 수 있어요.

### 이미지로 만들기
꾸미기 화면의 "🖼 이미지로 만들기"에 그림을 올리거나 끌어다 놓기·Ctrl+V 로 붙여넣어요.

- **그림 그대로 아바타로**: 단색 배경을 자동으로 지우고(테두리에서 번지는 방식이라 캐릭터 안의 같은 색은 남아요), 흰 스티커 테두리를 둘러
  2D 스탠디로 광장에 세워요. 이미지는 Supabase Storage `avatars` 버킷(공개, PNG 1MB 이하)에 올라가서 다른 접속자에게도 보여요.
  배경이 복잡한 사진은 지우지 않으니, 단색 배경 그림이나 투명 PNG가 가장 잘 나와요. 체형 칩으로 크기(2등신·4등신·롱다리)를 바꿀 수 있어요.
- **그림 보고 3D로 만들기**: AI(Gemini/Claude)가 그림을 보고 스타일·체형·의상·색을 골라 3D 아바타를 만들어요.
  AI 키가 없으면 그림의 주요 색 3개만 지금 아바타에 입혀요.
- 올린 이미지는 방문자가 덮어쓰거나 지울 수 없어요. 지우려면 대시보드 → Storage → avatars 에서 지워요.

### AI 생성 켜기 (둘 중 하나, 둘 다 있으면 Gemini 우선)

Supabase 대시보드 → Edge Functions → Secrets 에 추가:

- `GEMINI_API_KEY` — Google AI Studio(https://aistudio.google.com)에서 무료로 발급. 기본 모델 `gemini-3.5-flash-lite`
  (`GEMINI_MODEL` 시크릿으로 변경 가능). 무료 등급은 호출 횟수 제한이 있고, 입력 내용이 Google 서비스 개선에 쓰일 수 있어요.
  요청은 `store: false`로 보내 Google 쪽에 대화가 저장되지 않게 했어요.
- `ANTHROPIC_API_KEY` — Claude(`claude-opus-5-5`), 유료. 아바타 1개에 대략 1~3센트.

함수에는 IP당 분당 6회 제한이 있어요.

## 실행 모드

| 모드 | 조건 | 동기화 범위 |
| --- | --- | --- |
| Supabase 실시간 | `config.js`에 URL·키 입력 | 링크로 들어온 모든 기기 |
| 로컬 데모 | `config.js` 비어 있음 | 같은 브라우저의 탭끼리 |
| 혼자 유영 | 연결 실패 시 자동 전환 | 나 혼자 (아바타·꾸미기는 계속 동작) |

## 로컬에서 열기

```
python -m http.server 5173
```
브라우저에서 http://localhost:5173

## Supabase 연결 (실제 멀티플레이)

1. https://supabase.com 에서 새 프로젝트 만들기 (Free 플랜)
2. SQL Editor 에서 `supabase/schema.sql` 내용을 붙여넣고 Run
3. Project Settings → API 에서 **Project URL** 과 **anon / publishable 키** 복사
4. `config.js` 에 붙여넣기 (service_role / secret 키는 절대 넣지 말 것)
5. 새로고침 → 중앙 타워 패널의 서버 상태가 `Supabase 실시간` 으로 보이면 성공

Realtime 설정에서 "Allow public access"(공개 채널 허용)가 꺼져 있으면 연결이 실패하니 켜 두세요.

## Vercel 배포 (QR 접속용)

빌드 과정이 없는 정적 사이트라 폴더 그대로 올리면 돼요.

- GitHub에 이 폴더를 올린 뒤 Vercel → Add New Project → 저장소 선택 → Framework: Other → Deploy
- 또는 터미널에서 `npx vercel` (처음 한 번 로그인 필요)

배포된 주소로 들어가서 설정 → QR 코드를 띄우면 휴대폰으로 바로 입장할 수 있어요.

## 운영 메모 (기획서 6장)

- 이동 좌표는 150ms 간격으로만 전송하고 받는 쪽에서 보간 → 메시지 사용량 절약
- 채팅 1.5초, 파동 2초, 방명록 10초 쿨타임
- 30초 이상 응답 없는 아바타는 자동 정리, 탭을 닫으면 Presence로 즉시 퇴장
- Supabase Free 플랜은 7일간 활동이 없으면 프로젝트가 일시 중지돼요. 발표 전에 한 번 접속해 두세요.
- 방명록 수정/삭제는 대시보드 Table Editor 에서만 가능
