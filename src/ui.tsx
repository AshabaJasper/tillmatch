import {
  ArrowUpRight,
  Check,
  CircleX,
  Combine,
  Copy,
  Github,
  HelpCircle,
  ReceiptText,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { formatNumber, type Result, type Status } from "./match.ts";
import { along, moneyTrail } from "./trail.ts";
import "./style.css";

export const REPO = "https://github.com/AshabaJasper/tillmatch";
const PORTFOLIO = "https://ashabajasper.github.io/AshabaJasper/";

const looks: Record<Status, [LucideIcon, "good" | "caution" | "bad"]> = {
  "Wrong amount": [TriangleAlert, "bad"],
  "Sale not paid": [CircleX, "bad"],
  "Payout with no sale": [HelpCircle, "caution"],
  "Duplicate reference": [Copy, "caution"],
  "Fee only": [ReceiptText, "good"],
  Matched: [Check, "good"],
};

/** A class is always a word with an icon. Colour only repeats what they say. */
export function Tag({ status }: { status: Status }) {
  const [Icon, tone] = looks[status];
  return (
    <span className={"tag " + tone}>
      <Icon size={16} aria-hidden />
      {status}
    </span>
  );
}

export const signed = (n: number) => (n > 0 ? "+" : "") + formatNumber(n);

type Step = {
  label: string;
  amount: number;
  bars: [string, { left: string; width: string }][];
  total?: boolean;
};

/** The money trail: one sale as a sum you can read downwards, with a bar for each step. */
export function MoneyTrail({ row, large }: { row: Result; large?: boolean }) {
  const t = moneyTrail(row);
  const span = (from: number, to: number) => ({
    left: along(t, Math.min(from, to)) + "%",
    width: Math.abs(along(t, to) - along(t, from)) + "%",
  });
  const outcome =
    t.difference === 0
      ? { label: "Nothing missing", tone: "good" }
      : t.difference < 0
        ? { label: "Missing", tone: "bad" }
        : !row.sales.length
          ? { label: "Not explained", tone: "caution" }
          : { label: "Too much", tone: "caution" };
  const till: Step = {
    label: "The till recorded",
    amount: t.sale,
    bars: [["till", span(0, t.sale)]],
  };
  // With no sale there is nothing to expect, so add up what the statement shows instead.
  const steps: Step[] = !row.sales.length
    ? [
        till,
        {
          label: "Did arrive",
          amount: t.actual,
          bars: [["actual", span(0, t.actual)]],
        },
        {
          label: "Fee taken before that",
          amount: t.fee,
          bars: [["fee", span(t.actual, t.actual + t.fee)]],
        },
      ]
    : [
        till,
        {
          label: "Fee taken",
          amount: -t.fee,
          bars: [["fee", span(t.expected, t.sale)]],
        },
        {
          label: "Should arrive",
          amount: t.expected,
          bars: [["expected", span(0, t.expected)]],
          total: true,
        },
        {
          label: "Did arrive",
          amount: t.actual,
          bars: [
            ["actual", span(0, t.actual)],
            ["gap " + outcome.tone, span(t.actual, t.expected)],
          ],
        },
      ];
  return (
    <div className={large ? "trail large" : "trail"}>
      <dl>
        {steps.map((s) => (
          <div key={s.label} className={s.total ? "step total" : "step"}>
            <dt>{s.label}</dt>
            <dd className="amount">{formatNumber(s.amount || 0)}</dd>
            <dd className="track" aria-hidden>
              {s.bars.map(([name, style]) => (
                <i key={name} className={name} style={style} />
              ))}
              {t.start > 0 && !s.label.startsWith("Fee") && <b className="cut" />}
            </dd>
          </div>
        ))}
        <div className={"step outcome " + outcome.tone}>
          <dt>{outcome.label}</dt>
          <dd className="amount">{formatNumber(Math.abs(t.difference))}</dd>
        </div>
      </dl>
      <p className="note">
        Amounts in Uganda shillings (UGX).
        {t.start > 0 &&
          ` The bars are cut: they start at ${formatNumber(t.start)} so that small gaps are visible.`}
      </p>
    </div>
  );
}

export function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight size={16} aria-hidden />
    </a>
  );
}

export function Masthead() {
  return (
    <header>
      <div className="wrap">
        <a className="brand" href="#top">
          <Combine size={22} aria-hidden />
          TillMatch
        </a>
        <nav aria-label="Links">
          <a href={PORTFOLIO} aria-label="Ashaba Jasper - ML and data portfolio">
            <span className="wide">Ashaba Jasper - ML and data portfolio</span>
            <span className="narrow">Portfolio</span>
          </a>
          <a href={REPO}>
            <Github size={18} aria-hidden />
            Code
          </a>
        </nav>
      </div>
    </header>
  );
}
