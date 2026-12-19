export function Seg<T extends string | number>(props: { value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: (v: T) => boolean }) {
  return (
    <div className="seg">
      {props.options.map(([v, label]) => (
        <button key={String(v)} className={v === props.value ? "on" : ""} disabled={props.disabled?.(v)} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}
