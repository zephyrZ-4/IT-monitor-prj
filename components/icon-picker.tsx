"use client";

import { useEffect, useId, useRef, useState } from "react";
import { NavIcon } from "@/components/nav-icon";
import { NAV_ICON_OPTIONS, type NavIconName } from "@/lib/nav-icons";

export function IconPicker({ value, onChange, disabled }: { value: NavIconName; onChange: (icon: NavIconName) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = NAV_ICON_OPTIONS.find(item => item.id === value) ?? NAV_ICON_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return <div className="icon-picker" ref={rootRef}>
    <button
      type="button"
      className="icon-picker-trigger"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={listId}
      disabled={disabled}
      onClick={() => setOpen(current => !current)}
    >
      <NavIcon name={value} />
      <span>{selected.label}</span>
      <span className="icon-picker-action">选择图标</span>
    </button>
    {open && <div className="icon-picker-panel" id={listId} role="listbox" aria-label="选择图标">
      {NAV_ICON_OPTIONS.map(item => <button
        key={item.id}
        type="button"
        role="option"
        aria-selected={value === item.id}
        aria-pressed={value === item.id}
        title={item.label}
        disabled={disabled}
        onClick={() => { onChange(item.id); setOpen(false); }}
      >
        <NavIcon name={item.id} />
        <span>{item.label}</span>
      </button>)}
    </div>}
  </div>;
}
