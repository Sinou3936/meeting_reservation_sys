import { logout } from "./actions";
import { NavLink } from "./nav-link";
import { getUser } from "./session";

export async function SiteHeader() {
  // api가 꺼져 있어도 헤더 때문에 전체 화면이 깨지지 않게 한다 (오류는 각 페이지에서 보여준다)
  const user = await getUser().catch(() => null);
  if (!user) return null;

  return (
    <nav className="flex items-center gap-1 text-sm">
      <NavLink href="/">현황</NavLink>
      <NavLink href="/chat">채팅</NavLink>
      <NavLink href="/my">내 예약</NavLink>
      {user.isAdmin && <NavLink href="/approvals">승인</NavLink>}
      <form action={logout}>
        <button type="submit" className="min-h-11 cursor-pointer px-2 text-muted hover:text-ink">
          로그아웃
        </button>
      </form>
    </nav>
  );
}
