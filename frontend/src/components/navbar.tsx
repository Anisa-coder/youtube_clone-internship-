"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bell, Clock3, CreditCard, Download, LogOut, Menu, Moon, Plus, Search, ShieldCheck, Sun, UserRound, Video, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useNavigation } from "@/components/navigation-context";
import { useAuth } from "@/components/auth-context";
import { notifyError } from "@/lib/notify";
import { avatarUrl } from "@/lib/api";
import MeetingsMenu from "@/components/meetings-menu";

export default function Navbar() {
  const router = useRouter();
  const { toggleSidebar, closeSidebar } = useNavigation();
  const { user, loading, signIn, signOut, updateTheme } = useAuth();
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [themeSaving, setThemeSaving] = useState(false);
  const accountArea = useRef<HTMLDivElement>(null);
  const profileButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => { if (!accountArea.current?.contains(event.target as Node)) { setProfileOpen(false); setNotificationsOpen(false); } };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (!profileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setProfileOpen(false);
      profileButton.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [profileOpen]);

  function search(event: FormEvent) {
    event.preventDefault();
    setSearchOpen(false);
    router.push(query.trim() ? `/?q=${encodeURIComponent(query.trim())}` : "/");
  }

  const closeMenus = () => { setProfileOpen(false); setNotificationsOpen(false); };
  async function toggleTheme() {
    if (!user || themeSaving) return;
    setThemeSaving(true);
    try { await updateTheme(user.theme === "dark" ? "light" : "dark"); }
    catch (cause) { notifyError(cause, "Could not update your theme."); }
    finally { setThemeSaving(false); }
  }
  return (
    <header className={`topbar${searchOpen ? " search-open" : ""}`}>
      <div className="brand-block">
        <button className="icon-button menu-button" aria-label="Toggle navigation" onClick={toggleSidebar}>
          <Menu size={23} />
        </button>
        <Link className="brand" href="/" aria-label="YouTube home">
          <Image src="/youtube.svg" width={31} height={22} alt="" />
          <span>YouTube</span><sup>IN</sup>
        </Link>
      </div>

      <form id="site-search" className="search-form" role="search" onSubmit={search} onKeyDown={event => { if (event.key === "Escape") setSearchOpen(false); }}>
        <button className="icon-button search-close" type="button" aria-label="Close search" onClick={() => setSearchOpen(false)}><X size={21} /></button>
        <div className="search-box">
          <input ref={searchInput} value={query} onChange={event => setQuery(event.target.value)} type="search" placeholder="Search videos" aria-label="Search videos" />
          <button type="submit" aria-label="Search"><Search size={21} /></button>
        </div>
      </form>

      <div className="account-actions" ref={accountArea}>
        <button className="icon-button mobile-search-button" type="button" aria-label={searchOpen ? "Close search" : "Open search"} aria-controls="site-search" aria-expanded={searchOpen} onClick={() => { closeMenus(); setSearchOpen(open => !open); }}><Search size={21} /></button>
        <MeetingsMenu onOpen={() => { closeMenus(); setSearchOpen(false); }} />
        {user && <Link className="create-button channel-create-link" href="/studio#upload" aria-label="Upload a video in Creator Studio" onClick={() => { closeMenus(); if (window.matchMedia("(max-width: 900px)").matches) closeSidebar(); }}><Plus size={21} /><span>Create</span></Link>}
        {user && <div className="notification-menu-wrap">
          <button className="icon-button notification-button" type="button" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => { setNotificationsOpen(open => !open); setProfileOpen(false); }}><Bell size={22} /></button>
          {notificationsOpen && <div className="notification-popover" role="status"><Bell size={28} /><strong>No notifications</strong><span>New activity will appear here.</span></div>}
        </div>}
        {user && <button className="icon-button theme-toggle" type="button" disabled={themeSaving} aria-label={`Switch to ${user.theme === "dark" ? "light" : "dark"} theme`} title={`Switch to ${user.theme === "dark" ? "light" : "dark"} theme`} onClick={() => void toggleTheme()}>
          {user.theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
        </button>}
        {user ? <div className="profile-menu-wrap">
          <button ref={profileButton} className="avatar avatar-main" type="button" aria-label="Open profile menu" aria-expanded={profileOpen} onClick={() => { setProfileOpen(open => !open); setNotificationsOpen(false); }}>
            {user.picture ? <img src={avatarUrl(user.picture)} alt="" /> : <span aria-hidden="true">{user.name.charAt(0).toUpperCase() || "U"}</span>}
          </button>
          {profileOpen && <div className="profile-menu" role="group" aria-label="Account menu">
            <div className="profile-menu-header">
              <div className="avatar">{user.picture ? <img src={avatarUrl(user.picture)} alt="" /> : user.name.charAt(0).toUpperCase() || "U"}</div>
              <div><strong>{user.name}</strong><span>@{user.username}</span><Link href="/channel" onClick={closeMenus}>View your channel</Link></div>
            </div>
            <div className="profile-menu-section">
              <Link href="/profile" onClick={closeMenus}><UserRound aria-hidden="true" />Your profile</Link>
              <Link href="/studio" onClick={closeMenus}><Video aria-hidden="true" />Creator Studio</Link>
              <button type="button" onClick={() => { closeMenus(); void signOut().catch(cause => notifyError(cause, "Could not sign out.")); }}><LogOut aria-hidden="true" />Sign out</button>
            </div>
            <div className="profile-menu-section">
              <Link href="/watch-later" onClick={closeMenus}><Clock3 aria-hidden="true" />Watch later</Link>
              <Link href="/profile/downloads" onClick={closeMenus}><Download aria-hidden="true" />Downloads</Link>
              <Link href="/profile/subscription" onClick={closeMenus}><CreditCard aria-hidden="true" />Purchases and membership</Link>
            </div>
            <div className="profile-menu-section">
              <button type="button" disabled={themeSaving} onClick={() => void toggleTheme()}>{user.theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}Appearance: {user.theme === "dark" ? "Dark" : "Light"}</button>
              <button type="button" onClick={() => { setNotificationsOpen(true); setProfileOpen(false); }}><Bell aria-hidden="true" />Notifications</button>
              <Link href="/profile/security" onClick={closeMenus}><ShieldCheck aria-hidden="true" />Account security</Link>
              {user.isAdmin && <Link href="/admin" onClick={closeMenus}><ShieldCheck aria-hidden="true" />Admin</Link>}
            </div>
          </div>}
        </div> : !loading && <button className="account-action-button" type="button" onClick={signIn}>Sign in</button>}
      </div>
    </header>
  );
}
