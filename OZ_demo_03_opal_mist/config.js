// Supabase 연결 설정 (프로젝트: mini-oz, 도쿄 리전)
// Supabase 대시보드 → Project Settings → API Keys 에서 확인할 수 있어요.
//  - SUPABASE_URL      : Project URL
//  - SUPABASE_ANON_KEY : publishable 키 (sb_publishable_...)
// publishable 키는 브라우저에 공개돼도 되는 키예요 (RLS 정책으로 보호됨).
// ⚠ secret / service_role 키는 절대 여기에 넣지 마세요.
// 둘 다 비워 두면 같은 브라우저 탭끼리만 동기화되는 로컬 데모 모드로 동작해요.
export const CONFIG = {
  SUPABASE_URL: 'https://hcecycwwfzktcblkzysq.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_JG-0t3K6jvl_7eaJW_mdSg_YL-gDPNg',
};
