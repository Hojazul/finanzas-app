export default function AmountInput({ value, onChange, ...props }) {
  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck="false"
      value={value}
      onChange={(e) => {
        const next = e.target.value
        if (/^[0-9.,\s-]*$/.test(next)) onChange(e)
      }}
      {...props}
    />
  )
}
