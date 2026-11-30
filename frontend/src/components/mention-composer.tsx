"use client";

import { useEffect, useRef, useState } from "react";
import { api, type PublicUser } from "@/lib/api";

export default function MentionComposer({ id, value, onChange, placeholder }: {
  id: string; value: string; onChange: (value: string) => void; placeholder: string;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [suggestions, setSuggestions] = useState<PublicUser[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const match = value.slice(0, cursor ?? value.length).match(/@([a-z0-9_]{1,30})$/i);
  const query = match?.[1].toLowerCase() || "";

  useEffect(() => {
    if (!query) return;
    let active = true;
    const timer = window.setTimeout(() => {
      api<{ items: PublicUser[] }>(`/api/users?query=${encodeURIComponent(query)}`)
        .then(result => { if (active) setSuggestions(result.items); })
        .catch(() => { if (active) setSuggestions([]); });
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query]);

  function choose(username: string) {
    const cursor = input.current?.selectionStart ?? value.length;
    const before = value.slice(0, cursor).replace(/@[a-z0-9_]{1,30}$/i, `@${username} `);
    onChange(before + value.slice(cursor));
    setSuggestions([]);
    setCursor(before.length);
    input.current?.focus();
  }

  return <div className="mention-composer">
    <textarea ref={input} id={id} dir="auto" placeholder={placeholder} value={value}
      onChange={event => { onChange(event.target.value); setCursor(event.target.selectionStart); setSuggestions([]); }}
      onClick={event => setCursor(event.currentTarget.selectionStart)}
      onKeyUp={event => setCursor(event.currentTarget.selectionStart)}
      rows={2} maxLength={2000} required />
    {query && suggestions.length > 0 && <div className="mention-suggestions" role="listbox" aria-label="Mention a user">
      {suggestions.map(user => <button type="button" role="option" aria-selected="false" key={user.id} onMouseDown={event => event.preventDefault()} onClick={() => choose(user.username)}>
        <strong>@{user.username}</strong> <span>{user.name}</span>
      </button>)}
    </div>}
  </div>;
}
