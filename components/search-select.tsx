"use client";

import { useEffect, useId, useRef, useState } from "react";

export function SearchSelect({ label, value, options, onChange, required = true }: {
  label: string; value: string; options: string[]; onChange: (value: string) => void; required?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const matches = options.filter(option => option.toLowerCase().includes(search.toLowerCase()));
  useEffect(() => {
    input.current?.setCustomValidity(required && !options.includes(value) ? "请从列表中选择" + label : "");
  }, [value, required, options, label]);

  function select(option: string) {
    onChange(option);
    setOpen(false);
    setSearch("");
  }

  return <div className="field search-select">
    <label htmlFor={id}>{label}{required && " *"}</label>
    <input ref={input} id={id} className="input" role="combobox" aria-autocomplete="list" aria-controls={id + "-options"} aria-expanded={open}
      aria-activedescendant={open && matches[active] ? id + "-option-" + active : undefined}
      value={open ? search : value} autoComplete="off" placeholder={options.length ? "输入关键词搜索并选择" : "暂无可选项"} required={required}
      onFocus={() => { setOpen(true); setSearch(""); setActive(0); }}
      onClick={() => { if (!open) { setOpen(true); setSearch(""); setActive(0); } }}
      onBlur={() => setOpen(false)}
      onChange={event => { setSearch(event.target.value); setActive(0); setOpen(true); onChange(""); }}
      onKeyDown={event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setOpen(true);
          setActive(index => Math.max(0, Math.min(matches.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
        } else if (event.key === "Enter" && open && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (matches[active]) select(matches[active]);
        } else if (event.key === "Escape") setOpen(false);
      }}/>
    {open && <div id={id + "-options"} className="search-select-options" role="listbox" aria-label={label}>
      {matches.map((option, index) => <button key={option} id={id + "-option-" + index} type="button" role="option" aria-selected={index === active}
        onMouseDown={event => event.preventDefault()} onClick={() => select(option)}>{option}</button>)}
      {!matches.length && <div className="muted">没有匹配选项</div>}
    </div>}
  </div>;
}
