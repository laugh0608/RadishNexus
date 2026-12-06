export function TicketTitleSearch({
  value,
  onChange,
  onSearch,
}: {
  value: string;
  onChange: (value: string) => void;
  onSearch: (query?: string) => void;
}) {
  const query = value.trim();
  const tooLong = [...query].length > 80;
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (!tooLong) onSearch(query || undefined);
      }}
    >
      <label>
        工单标题
        <input
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <button disabled={tooLong} type="submit">
        查找工单
      </button>
      {tooLong && <p role="status">标题查询最多 80 个字符。</p>}
    </form>
  );
}
