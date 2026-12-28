/** A headline with its first dollar amount highlighted: the one figure to notice. */
export function Marked({ children }: { children: string }) {
  const [before, amount, ...after] = children.split(/(\$[\d,]+)/);
  return <>{before}{amount && <span className="mark">{amount}</span>}{after.join("")}</>;
}
