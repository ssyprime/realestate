import { Calculator } from "./Calculator";
import { Checker } from "./Checker";

const BASE = "/lodgelab";
const PAGES = [
  { path: "/", label: "수익 계산기", el: () => <Calculator /> },
  { path: "/check", label: "호스텔 판정기", el: () => <Checker /> },
];

export function App() {
  const sub = location.pathname.replace(BASE, "").replace(/\/$/, "") || "/";
  const page = PAGES.find((p) => p.path === sub) ?? PAGES[0];
  return (
    <div className="page">
      <header>
        <strong>숙박 투자 분석</strong>
        <nav>
          {PAGES.map((p) => (
            <a key={p.path} href={`${BASE}${p.path === "/" ? "/" : p.path}`} className={p === page ? "on" : ""}>
              {p.label}
            </a>
          ))}
        </nav>
      </header>
      {page.el()}
    </div>
  );
}
