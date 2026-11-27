import { useRef, useState } from "react";
import { useRouter } from "next/router";
import { useSession, signOut } from "next-auth/react";
import Link from "next/link";
import { IoIosFilm, IoIosHome, IoIosSettings, IoIosTv } from "react-icons/io";
import { BiSolidCameraMovie } from "react-icons/bi";
import { FaMagnifyingGlass } from "react-icons/fa6";
import { IoLogOut } from "react-icons/io5";

const navItemClass = "flex items-center justify-center p-2 sm:p-3 bg-[var(--input-bg)] rounded-lg transition-colors flex-shrink-0";

function NavItem({ href, title, active, onClick, children }: {
  href: string;
  title: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  if (active) {
    return (
      <span title={title} aria-current="page" className={`${navItemClass} opacity-60`}>
        {children}
      </span>
    );
  }

  return (
    <Link href={href} title={title} onClick={onClick} className={`${navItemClass} hover:bg-slate-800`}>
      {children}
    </Link>
  );
}

export function Header() {
  const { data: session, status } = useSession();
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const page = router.pathname;
  const isAdmin = (session?.user as { admin?: boolean } | undefined)?.admin === true;

  const handleSignOut = () => signOut({ callbackUrl: '/' });

  const handleSubmit = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!search.trim()) return;
    router.push(`/search?q=${encodeURIComponent(search.trim())}`);
    inputRef.current?.blur();
    setSearch("");
  };

  const eraseSearch = () => {
    setSearch("");
    inputRef.current?.blur();
  };

  if (status != "authenticated") return null;

  return (
    <header className="px-0 py-3 mx-4">
      <div className="flex flex-col sm:flex-row gap-3 sm:gap-2">
        <div className="flex flex-wrap gap-2 justify-center sm:justify-center">
          <NavItem href="/" title="Home" active={page == '/'} onClick={eraseSearch}>
            <IoIosHome size={20} />
          </NavItem>
          <NavItem href="/movies" title="Saved Movies" active={page == '/movies'} onClick={eraseSearch}>
            <BiSolidCameraMovie size={20} />
          </NavItem>
          <NavItem href="/shows" title="Saved Shows" active={page == '/shows'} onClick={eraseSearch}>
            <IoIosTv size={20} />
          </NavItem>
          <NavItem href="/playing" title="Now Playing" active={page == '/playing'} onClick={eraseSearch}>
            <IoIosFilm size={20} />
          </NavItem>
          {isAdmin && (
            <NavItem href="/admin" title="Admin Panel" active={page == '/admin'} onClick={eraseSearch}>
              <IoIosSettings size={20} />
            </NavItem>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            title="Sign Out"
            className="block sm:hidden p-2 sm:p-3 cursor-pointer bg-mist-800 hover:bg-mist-700 rounded-lg transition-colors flex-shrink-0"
          >
            <IoLogOut size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 w-full sm:w-auto min-w-0 gap-2">
          <input
            ref={inputRef}
            onChange={(e) => setSearch(e.target.value)}
            value={search}
            placeholder="Search..."
            className="flex-1 min-w-0 bg-[var(--input-bg)] text-gray-200 placeholder-gray-400 px-3 py-2 rounded-lg border border-[var(--border-color)] focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-sm"
          />
          <button
            type="submit"
            title="Search"
            className="py-2 px-3 sm:px-[14px] sm:py-3 cursor-pointer hover:bg-slate-900 bg-slate-800 rounded-full transition-colors flex-shrink-0"
          >
            <FaMagnifyingGlass size={16} />
          </button>
        </form>
        <button
          type="button"
          onClick={handleSignOut}
          title="Sign Out"
          className="hidden sm:block p-2 sm:p-3 cursor-pointer bg-mist-800 hover:bg-mist-700 rounded-lg transition-colors flex-shrink-0"
        >
          <IoLogOut size={20} />
        </button>
      </div>
    </header>
  );
}